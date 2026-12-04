import { typesIvaFee, typesPaymentSRI, typeDocument, typeRtFee } from './constants'
import type { IDataKey, Detail, Taxes, Tax, AdditionalDetails, Payment, IFullInvoiceData, ITotal } from './types/general'

const isBrowser = typeof window !== 'undefined' && typeof window.document !== 'undefined'

export function sanitizeXmlString(xml: string): string {
  let cleanXml = (xml || '').trim()
  const firstLT = cleanXml.indexOf('<')
  if (firstLT > 0) {
    cleanXml = cleanXml.substring(firstLT)
  }

  // 1. Si <comprobante> contiene una declaración <?xml ...?> no envuelta en CDATA,
  // la especificación W3C XML prohíbe <?xml fuera del inicio del documento (causando
  // "Invalid processing instruction: <?xml"). Se envuelve el contenido en CDATA.
  cleanXml = cleanXml.replace(
    /<((?:\w+:)?comprobante)\b([^>]*)>([\s\S]*?)<\/\1>/gi,
    (fullMatch, tag, attrs, inner) => {
      const trimmedInner = inner.trim()
      if (trimmedInner.includes('<?xml') && !trimmedInner.startsWith('<![CDATA[')) {
        return `<${tag}${attrs}><![CDATA[${trimmedInner}]]></${tag}>`
      }
      return fullMatch
    }
  )

  // 2. Si existen declaraciones <?xml ...?> secundarias fuera de bloques CDATA,
  // removerlas para evitar que el parser del navegador aborte el procesamiento.
  const cdataRegex = /<!\[CDATA\[[\s\S]*?\]\]>/gi
  const cdataBlocks: string[] = []
  const placeholderPrefix = '___SRI_CDATA_BLOCK_'
  const withPlaceholders = cleanXml.replace(cdataRegex, (match) => {
    const idx = cdataBlocks.length
    cdataBlocks.push(match)
    return `${placeholderPrefix}${idx}___`
  })

  let isFirstXmlDecl = true
  const sanitized = withPlaceholders.replace(/<\?xml\b[\s\S]*?\?>/gi, (match) => {
    if (isFirstXmlDecl) {
      isFirstXmlDecl = false
      return match
    }
    return ''
  })

  cleanXml = sanitized.replace(new RegExp(`${placeholderPrefix}(\\d+)___`, 'g'), (_, idxStr) => {
    const idx = Number.parseInt(idxStr, 10)
    return cdataBlocks[idx] ?? ''
  })

  return cleanXml
}

function parseFromStringSafe(parser: any, cleanXml: string): Document {
  const doc = parser.parseFromString(cleanXml, 'text/xml')
  const errorElements = doc.getElementsByTagName('parsererror')
  if (errorElements.length === 0) {
    return doc
  }

  const errText = errorElements[0]?.textContent || ''
  const isMultiRootOrExtraContent = /extra content at the end of the document|only one root|outside of root node|junk after document element/i.test(errText)

  if (isMultiRootOrExtraContent) {
    // Intento 1: Envolver en un contenedor raíz <sriContainer> (p. ej. múltiples <autorizacion> o comprobantes concatenados)
    const xmlDeclMatch = cleanXml.match(/^<\?xml\b[\s\S]*?\?>/i)
    const xmlDecl = xmlDeclMatch ? xmlDeclMatch[0] : ''
    const bodyWithoutDecl = xmlDecl ? cleanXml.slice(xmlDecl.length) : cleanXml
    const wrapped = `${xmlDecl}\n<sriContainer>${bodyWithoutDecl}</sriContainer>`

    const wrappedDoc = parser.parseFromString(wrapped, 'text/xml')
    if (wrappedDoc.getElementsByTagName('parsererror').length === 0) {
      return wrappedDoc
    }

    // Intento 2: Extraer el primer bloque de comprobante o autorización completo ignorando basura al final
    const rootMatch = cleanXml.match(
      /<((?:\w+:)?(?:autorizacion|autorizaciones|Envelope|factura|notaCredito|notaDebito|comprobanteRetencion|guiaRemision|liquidacionCompra))\b[^>]*>[\s\S]*?<\/\1>/i
    )
    if (rootMatch) {
      const singleDoc = `${xmlDecl}\n${rootMatch[0]}`
      const singleDocParsed = parser.parseFromString(singleDoc, 'text/xml')
      if (singleDocParsed.getElementsByTagName('parsererror').length === 0) {
        return singleDocParsed
      }
    }
  }

  throw new Error(errText || 'Error de parseo de XML')
}

export function parseXmlString(xml: string): Document {
  const cleanXml = sanitizeXmlString(xml)
  if (isBrowser) {
    const parser = new DOMParser()
    return parseFromStringSafe(parser, cleanXml)
  } else {
    const GlobalDOMParser = (globalThis as any).DOMParser
    if (GlobalDOMParser) {
      const parser = new GlobalDOMParser()
      return parseFromStringSafe(parser, cleanXml)
    }
    throw new Error('DOMParser no está disponible globalmente. Para entornos SSR / Node.js, por favor define globalThis.DOMParser usando una librería como @xmldom/xmldom.')
  }
}

export function getDataAccessKey(key: string): IDataKey {
  let emissionDate = ''
  let identify = ''
  let numero_doc = key.slice(24, 39)
  let type = ''
  let mode = null
  type = key.slice(8, 10)
  identify = key.slice(10, 23)
  mode = key.slice(23, 24)

  emissionDate = key.slice(0, 8)
  emissionDate = `${emissionDate.slice(0, 2)}/${emissionDate.slice(2, 4)}/${emissionDate.slice(4, 8)}`
  numero_doc = `${numero_doc.slice(0, 3)}-${numero_doc.slice(3, 6)}-${numero_doc.slice(6, 15)}`
  const name_doc = typeDocument.find(rs => rs.value === type)?.label ?? ''
  return {
    emissionDate: emissionDate,
    ruc: identify,
    numberDoc: numero_doc,
    type,
    typeWithName: name_doc,
    typeWithCode: type,
    mode,
  }
}

export function getKeyData(key: string): IDataKey {
  return getDataAccessKey(key)
}

export function getPagos(doc: Document): Payment[] {
  const result: Payment[] = []
  const data = doc?.getElementsByTagName('pagos') as HTMLCollectionOf<HTMLElement>
  if (!data)
    return result

  const firstElement = data.item(0)?.children // Obtiene el primer elemento
  if (!firstElement)
    return result

  for (let i = 0; i < firstElement.length; i++) {
    const child = firstElement[i]
    if (child?.tagName) {
      const codePago = child.getElementsByTagName('formaPago')[0]?.textContent || ''
      const namePago = typesPaymentSRI.find(rs => rs.value === codePago)?.label || (codePago ? `CÓDIGO ${codePago}` : 'OTROS')
      const obj = {
        formaPago: namePago,
        total: child.getElementsByTagName('total')[0]?.textContent || '',
        plazo: child.getElementsByTagName('plazo')[0]?.textContent || '',
        unidadTiempo: child.getElementsByTagName('unidadTiempo')[0]?.textContent || '',
      }
      result.push(obj)
    }
  }

  return result
}

export function getInfoAdicional(doc: Document): { name: string, value: string }[] {
  const result: { name: string, value: string }[] = []
  const data = doc?.getElementsByTagName('infoAdicional') as HTMLCollectionOf<HTMLElement>
  if (!data)
    return result

  const firstElement = data.item(0)?.children // Obtiene el primer elemento
  if (firstElement) {
    for (let i = 0; i < firstElement.length; i++) {
      const child = firstElement[i]
      if (child?.tagName) {
        const obj = {
          name: child.getAttribute('nombre') || child.getAttribute('name') || '',
          value: child.textContent || '',
        }
        result.push(obj)
      }
    }
  }
  return result
}

export function getInfoInvoice(doc: Document): Record<string, string> {
  const data = doc?.getElementsByTagName('infoFactura') as HTMLCollectionOf<HTMLElement>
  if (!data)
    return {}

  const result: Record<string, string> = {}
  const firstElement = data.item(0)?.children // Obtiene el primer elemento

  if (firstElement) {
    for (let i = 0; i < firstElement.length; i++) {
      const child = firstElement[i]
      switch (child?.tagName) {
        case 'pagos':
        case 'totalConImpuestos':
          continue
        case undefined:
          break
        default:
          if (child?.tagName)
            result[child.tagName || 'na'] = child.textContent || ''
          break
      }
    }
  }

  return result
}

export function getInfoLiquidacionCompra(doc: Document): Record<string, string> {
  const data = doc?.getElementsByTagName('infoLiquidacionCompra') as HTMLCollectionOf<HTMLElement>
  if (!data)
    return {}

  const result: Record<string, string> = {}
  const firstElement = data.item(0)?.children // Obtiene el primer elemento

  if (firstElement) {
    for (let i = 0; i < firstElement.length; i++) {
      const child = firstElement[i]
      switch (child?.tagName) {
        case 'pagos':
        case 'totalConImpuestos':
        case 'reembolsos':
          continue
        case undefined:
          break
        default:
          if (child?.tagName)
            result[child.tagName || 'na'] = child.textContent || ''
          break
      }
    }
  }

  return result
}

export function getDetailsInvoiceNc(doc: Document): Detail[] {
  const data = doc?.getElementsByTagName('detalles') as HTMLCollectionOf<HTMLElement>
  const result: Detail[] = []
  if (!data)
    return result

  const firstElement = data.item(0)?.children // Obtiene el primer elemento
  if (firstElement) {
    for (let i = 0; i < firstElement.length; i++) {
      const elementDetail = firstElement[i]
      if (!elementDetail?.children)
        continue

      const impuestosElement = elementDetail?.getElementsByTagName('impuestos')[0]?.children
      const impuestos: Taxes = {
        impuesto: [],
      }
      if (impuestosElement) {
        for (let k = 0; k < impuestosElement.length; k++) {
          const impuestoElement = impuestosElement[k]
          const tax: Tax = {
            codigo: impuestoElement?.getElementsByTagName('codigo')[0]?.textContent || '',
            codigoPorcentaje: impuestoElement?.getElementsByTagName('codigoPorcentaje')[0]?.textContent || '',
            descuentoAdicional: impuestoElement?.getElementsByTagName('descuentoAdicional')[0]?.textContent || undefined,
            baseImponible: impuestoElement?.getElementsByTagName('baseImponible')[0]?.textContent || '',
            tarifa: impuestoElement?.getElementsByTagName('tarifa')[0]?.textContent || '',
            valor: impuestoElement?.getElementsByTagName('valor')[0]?.textContent || '',
          }
          impuestos.impuesto.push(tax)
        }
      }
      const detAdicionalElement = elementDetail?.getElementsByTagName('detallesAdicionales')[0]?.children
      const detallesAdicionales: AdditionalDetails = {
        detAdicional: [],
      }
      if (detAdicionalElement) {
        for (let k = 0; k < detAdicionalElement.length; k++) {
          const detAdicionalElementItem = detAdicionalElement[k]
          const item = {
            '@nombre': detAdicionalElementItem?.getElementsByTagName('nombre')[0]?.textContent || detAdicionalElementItem?.getAttribute('nombre') || detAdicionalElementItem?.getAttribute('name') || '',
            '@valor': detAdicionalElementItem?.getElementsByTagName('valor')[0]?.textContent || detAdicionalElementItem?.getAttribute('valor') || detAdicionalElementItem?.getAttribute('value') || '',
          }
          detallesAdicionales.detAdicional.push(item)
        }
      }
      const codigoPrincipal = elementDetail?.getElementsByTagName('codigoPrincipal')[0]?.textContent
        || elementDetail?.getElementsByTagName('codigoInterno')[0]?.textContent
        || ''
      const codigoAuxiliar = elementDetail?.getElementsByTagName('codigoAuxiliar')[0]?.textContent
        || elementDetail?.getElementsByTagName('codigoAdicional')[0]?.textContent
        || undefined
      const codigoInterno = elementDetail?.getElementsByTagName('codigoInterno')[0]?.textContent || undefined
      const codigoAdicional = elementDetail?.getElementsByTagName('codigoAdicional')[0]?.textContent || undefined

      const detail: Detail = {
        codigoPrincipal,
        codigoAuxiliar,
        codigoInterno,
        codigoAdicional,
        descripcion: elementDetail?.getElementsByTagName('descripcion')[0]?.textContent || '',
        unidadMedida: elementDetail?.getElementsByTagName('unidadMedida')[0]?.textContent || undefined,
        cantidad: elementDetail?.getElementsByTagName('cantidad')[0]?.textContent || '',
        precioUnitario: elementDetail?.getElementsByTagName('precioUnitario')[0]?.textContent || '0',
        precioSinSubsidio: elementDetail?.getElementsByTagName('precioSinSubsidio')[0]?.textContent || undefined,
        descuento: elementDetail?.getElementsByTagName('descuento')[0]?.textContent || '0',
        impuestos,
        detallesAdicionales: detallesAdicionales.detAdicional.length > 0 ? detallesAdicionales : undefined,
        precioTotalSinImpuesto: elementDetail?.getElementsByTagName('precioTotalSinImpuesto')[0]?.textContent || '0',
      }
      result.push(detail)
    }
  }

  return result
}

export function getTotals(doc: Document): { name: string, valor: string | number }[] {
  const accessKey = doc?.getElementsByTagName('claveAcceso')[0]?.textContent || ''

  const datakey = getDataAccessKey(accessKey)
  const codDoc = doc?.getElementsByTagName('codDoc')[0]?.textContent || datakey?.type || ''
  switch (codDoc) {
    case '01':
    case '03': {
      return getTotalInvoice(doc)
    }
    case '04': {
      return getTotalCreditNote(doc)
    }
    default:
      return []
  }
}

export function getInfoTributaria(doc: Document): Record<string, string> {
  const data = doc?.getElementsByTagName('infoTributaria') as HTMLCollectionOf<HTMLElement>
  if (!data)
    return {}
  const result: Record<string, string> = {}
  const firstElement = data.item(0)?.children // Obtiene el primer elemento
  if (firstElement) {
    for (let i = 0; i < firstElement.length; i++) {
      const child = firstElement[i]
      if (child?.tagName) {
        result[child.tagName || 'na'] = child.textContent || ''
      }
    }
  }
  return result
}

export function serializeXmlNode(node: Node): string {
  if (typeof XMLSerializer !== 'undefined') {
    return new XMLSerializer().serializeToString(node)
  }
  const GlobalXMLSerializer = (globalThis as any).XMLSerializer
  if (GlobalXMLSerializer) {
    const serializer = new GlobalXMLSerializer()
    return serializer.serializeToString(node)
  }
  if ('outerHTML' in (node as any) && typeof (node as any).outerHTML === 'string') {
    return (node as any).outerHTML
  }
  if (typeof (node as any).toString === 'function') {
    return (node as any).toString()
  }
  throw new Error('XMLSerializer no está disponible globalmente.')
}

const VOUCHER_TAGS = ['factura', 'notaCredito', 'notaDebito', 'comprobanteRetencion', 'guiaRemision', 'liquidacionCompra']

export function parseXml(xml: string) {
  if (!xml) {
    throw new Error('No se ha recibido el XML, el xml está vacío')
  }
  try {
    const dataOfSri = parseXmlString(xml)
    const rootTagName = dataOfSri.documentElement?.localName || dataOfSri.documentElement?.tagName || ''
    const isSoapEnvelope = /envelope/i.test(rootTagName) || /autorizacionComprobanteResponse/i.test(rootTagName)

    let isStandardFormat = !isSoapEnvelope

    const fechaAutorizacion = dataOfSri.getElementsByTagName('fechaAutorizacion')[0]?.textContent?.trim()
      || dataOfSri.getElementsByTagName('fechaAutorizacion')[0]?.innerHTML?.trim()

    const comprobante = dataOfSri.getElementsByTagName('comprobante')[0]
    let accessKey = ''
    let dataComprobante: Document

    if (comprobante) {
      // Check if comprobante contains child element(s) (e.g. <factura>, etc. directly as XML nodes)
      const childElement = comprobante.firstElementChild || Array.from(comprobante.childNodes || []).find(n => n.nodeType === 1) as Element | undefined

      if (childElement) {
        isStandardFormat = false
        const serialized = serializeXmlNode(childElement)
        dataComprobante = parseXmlString(serialized)
      }
      else {
        // Look for CDATA section (nodeType 4)
        const childNodes = comprobante.childNodes || []
        let cdataContent = ''
        for (let i = 0; i < childNodes.length; i++) {
          if (childNodes[i]?.nodeType === 4) {
            cdataContent = childNodes[i]?.nodeValue?.trim() || ''
            break
          }
        }
        if (!cdataContent) {
          const text = comprobante.textContent?.trim() || ''
          if (text.startsWith('<')) {
            cdataContent = text
          }
        }

        if (cdataContent) {
          dataComprobante = parseXmlString(cdataContent)
        }
        else {
          let foundVoucher: Element | null = null
          for (const tag of VOUCHER_TAGS) {
            const el = dataOfSri.getElementsByTagName(tag)[0]
            if (el) {
              foundVoucher = el
              break
            }
          }
          if (foundVoucher) {
            isStandardFormat = false
            dataComprobante = parseXmlString(serializeXmlNode(foundVoucher))
          }
          else {
            dataComprobante = dataOfSri
          }
        }
      }
    }
    else {
      // No <comprobante> tag found
      const isRootVoucher = VOUCHER_TAGS.some(t => t.toLowerCase() === rootTagName.toLowerCase())
      if (isRootVoucher) {
        dataComprobante = dataOfSri
      }
      else {
        let foundVoucher: Element | null = null
        for (const tag of VOUCHER_TAGS) {
          const el = dataOfSri.getElementsByTagName(tag)[0]
          if (el) {
            foundVoucher = el
            break
          }
        }
        if (foundVoucher) {
          isStandardFormat = false
          dataComprobante = parseXmlString(serializeXmlNode(foundVoucher))
        }
        else {
          dataComprobante = dataOfSri
        }
      }
    }

    // Extract access key with fallback
    accessKey = dataComprobante.getElementsByTagName('claveAcceso')[0]?.textContent?.trim()
      || dataComprobante.getElementsByTagName('claveAcceso')[0]?.innerHTML?.trim()
      || dataOfSri.getElementsByTagName('numeroAutorizacion')[0]?.textContent?.trim()
      || dataOfSri.getElementsByTagName('claveAccesoConsultada')[0]?.textContent?.trim()
      || dataOfSri.getElementsByTagName('claveAcceso')[0]?.textContent?.trim()
      || ''

    const dataKey = getDataAccessKey(accessKey)
    const codDoc = dataComprobante.getElementsByTagName('codDoc')[0]?.textContent?.trim() || dataKey.type
    const data = {
      numAuto: accessKey,
      dateAuto: fechaAutorizacion || undefined,
      documentData: dataComprobante,
      numberDocument: dataKey.numberDoc,
      typeDoc: codDoc || dataKey.type,
      emissionDate: dataKey.emissionDate,
      isStandardFormat,
    }
    return data
  }
  catch (e: any) {
    throw new TypeError(`Error al obtener datos del XML: ${e.message}`, { cause: e })
  }
}

function buildDocumentTotals(doc: Document, isCreditNote = false) {
  const dataTable: { name: string, valor: string | number }[] = []
  const allTypes = typesIvaFee.map((data) => {
    return {
      type: '2',
      code: data.code,
      name: data.label,
      fee: data.fee,
      base: 0,
      totalTax: 0,
    }
  })
  let totalIce = 0
  let totalIRBPNR = 0
  let totalDEVOLUCIONIVA = 0

  const totalConImpuestoElement = doc?.getElementsByTagName('totalConImpuestos')[0]

  if (!totalConImpuestoElement)
    return []

  for (let i = 0; i < totalConImpuestoElement.children.length; i++) {
    const child = totalConImpuestoElement.children[i]
    if (child?.tagName === 'totalImpuesto') {
      const cod = child.getElementsByTagName('codigo')[0]?.textContent || ''
      const codigoPorcentaje = child.getElementsByTagName('codigoPorcentaje')[0]?.textContent || ''
      switch (cod) {
        case '3':
          totalIce += Number.parseFloat(child.getElementsByTagName('valor')[0]?.textContent ?? '0')
          break
        case '5':
          totalIRBPNR += Number.parseFloat(child.getElementsByTagName('valor')[0]?.textContent ?? '0')
          break
        default:
          break
      }
      const valorDevolucionIva = child.getElementsByTagName('valorDevolucionIva')[0]?.textContent || undefined
      if (valorDevolucionIva) {
        totalDEVOLUCIONIVA += Number.parseFloat(valorDevolucionIva ?? '0')
      }

      const index = allTypes.findIndex((data) => {
        return data.code === codigoPorcentaje
      })
      if (index !== -1 && allTypes[index]) {
        const baseImponible = child.getElementsByTagName('baseImponible')[0]?.textContent || '0'
        const valor = child.getElementsByTagName('valor')[0]?.textContent || '0'

        allTypes[index].base = Number.parseFloat(baseImponible)
        allTypes[index].totalTax = Number.parseFloat(valor)
      }
    }
  }
  const newAllTypes = allTypes.filter(data => data.base > 0)
  newAllTypes.forEach((data) => {
    dataTable.push({ name: `SUBTOTAL ${data.fee} %`, valor: data.base })
  })
  const totalSinImpuestos = Number.parseFloat(doc?.getElementsByTagName('totalSinImpuestos')[0]?.textContent || '0')
  dataTable.push({ name: 'SUBTOTAL SIN IMPUESTOS', valor: totalSinImpuestos })

  let totalDescuento = 0
  const totalDescuentoTag = doc?.getElementsByTagName('totalDescuento')[0]?.textContent
  if (totalDescuentoTag) {
    totalDescuento = Number.parseFloat(totalDescuentoTag)
  }
  else if (isCreditNote) {
    const details = doc?.getElementsByTagName('detalles')[0]?.children
    if (details) {
      for (let i = 0; i < details.length; i++) {
        const descVal = Number.parseFloat(details[i]?.getElementsByTagName('descuento')[0]?.textContent || '0')
        if (!Number.isNaN(descVal)) {
          totalDescuento += descVal
        }
      }
    }
  }

  if (!isCreditNote || totalDescuento > 0) {
    dataTable.push({
      name: 'TOTAL DESCUENTO',
      valor: totalDescuento,
    })
  }

  dataTable.push({
    name: 'ICE',
    valor: totalIce,
  })
  const ivaTypes = newAllTypes.filter(rs => rs.fee > 0 || rs.code === '0')
  if (ivaTypes.length === 0) {
    dataTable.push({ name: 'IVA 0%', valor: 0 })
  }
  else {
    ivaTypes.forEach((data) => {
      const ivaLabel = data.code === '0' ? 'IVA 0%' : `IVA ${data.fee}%`
      dataTable.push({ name: ivaLabel, valor: data.totalTax })
    })
  }

  if (!isCreditNote || totalDEVOLUCIONIVA > 0) {
    dataTable.push({ name: 'TOTAL DEVOLUCIÓN IVA', valor: totalDEVOLUCIONIVA })
  }

  dataTable.push({
    name: 'IRBPNR',
    valor: totalIRBPNR,
  })

  if (!isCreditNote) {
    const propinaVal = doc?.getElementsByTagName('propina')[0]?.textContent
    const propina = propinaVal ? Number.parseFloat(propinaVal) : 0
    dataTable.push({
      name: 'PROPINA',
      valor: Number.isNaN(propina) ? 0 : propina,
    })
  }

  const importeTotal = Number.parseFloat(
    doc?.getElementsByTagName('importeTotal')[0]?.textContent
    || doc?.getElementsByTagName('valorModificacion')[0]?.textContent
    || doc?.getElementsByTagName('valorModificado')[0]?.textContent
    || '0'
  )
  dataTable.push({
    name: 'VALOR TOTAL',
    valor: importeTotal,
  })
  return dataTable
}

function getTotalInvoice(doc: Document) {
  return buildDocumentTotals(doc, false)
}

function getTotalCreditNote(doc: Document) {
  return buildDocumentTotals(doc, true)
}

export function nameCodeRetention(code: string): string {
  return code
}

export function getFullInvoiceDataFromXml(xmlString: string): IFullInvoiceData {
  const parsed = parseXml(xmlString)
  if (!parsed || !parsed.documentData) {
    throw new Error('No se pudo parsear el XML o no contiene datos del comprobante')
  }

  const doc = parsed.documentData
  return {
    accessKey: parsed.numAuto,
    dateAuthorization: parsed.dateAuto,
    numberDocument: parsed.numberDocument,
    typeDoc: parsed.typeDoc,
    emissionDate: parsed.emissionDate ?? '',
    documentData: doc,
    infoTributaria: getInfoTributaria(doc),
    infoFactura: getInfoInvoice(doc),
    infoLiquidacionCompra: getInfoLiquidacionCompra(doc),
    details: getDetailsInvoiceNc(doc),
    totals: getTotals(doc),
    payments: getPagos(doc),
    additionalInfo: getInfoAdicional(doc),
    isStandardFormat: parsed.isStandardFormat,
  }
}
