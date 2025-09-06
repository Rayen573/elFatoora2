export interface InvoiceData {
  header: {
    invoiceNumber?: string
    avoirNumber?: string
    marketNumber?: string
    documentType?: string
    decompteNumber?: string
    date?: string
    tunisDate?: string
    currency?: string
  }
  client: {
    identifier?: string
    name?: string
    address?: string
    city?: string
    postalCode?: string
  }
  items: Array<{
    code: string
    description: string
    unit: string
    quantity: number
    quantityRaw: string
    unitPrice: number
    unitPriceRaw: string
    totalPrice: number
    totalPriceRaw: string
  }>
  totals: Record<string, string>
  rawRows: any[][]
  raw: string[]
}

export function extractInvoiceInfo(data: any[][]): InvoiceData {
  const invoice: InvoiceData = {
    header: {},
    client: {},
    items: [],
    totals: {},
    rawRows: data,
    raw: data.map((r) => (Array.isArray(r) ? r.join(" ") : String(r))).filter(Boolean),
  }

  // Helper functions
  function cellText(v: any): string {
    return String(v || "").trim()
  }

  function up(v: any): string {
    return cellText(v).toUpperCase()
  }

  function escapeRegex(s: string): string {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  }

  // 1) Detect invoice number, MARCHE number, DECOMPTE presence & (try) DECOMPTE number
  for (let i = 0; i < data.length; i++) {
    const row = data[i] || []
    for (let j = 0; j < (row ? row.length : 0); j++) {
      const c = cellText(row[j])
      const u = c.toUpperCase()

      // invoice number patterns (Facture / Invoice)
      if (/FACTURE\s*N[:º]?/i.test(u) || /INVOICE\s*N[:º]?/i.test(u) || /FACTURE N/i.test(u)) {
        const m = c.match(/(\d+\/\d+|\d{1,8}[-/]?\d{1,8}|\d{3,}([/-]\d+)*)/)
        if (m) {
          invoice.header.invoiceNumber = m[1]
        } else {
          // Try adjacent cells if number not found in same cell
          const nextCell = String(row[j + 1] || "").match(/(\d+\/\d+|\d{1,8}[-/]?\d{1,8}|\d{3,}([/-]\d+)*)/)
          if (nextCell) {
            invoice.header.invoiceNumber = nextCell[1]
          }
        }
      }

      // Avoir number detection (explicit label)
      if (/AVOIR\s*N[:º]?/i.test(u) || /\bAVOIR\b/i.test(u) || /AVOIR N/i.test(u)) {
        const m = c.match(/(\d+\/\d+|\d{1,8}[-/]?\d{1,8}|\d{3,}([/-]\d+)*)/)
        if (m) {
          if (!invoice.header.invoiceNumber) {
            invoice.header.avoirNumber = m[1]
          }
        } else {
          // Try adjacent cells if number not found in same cell
          const nextCell = String(row[j + 1] || "").match(/(\d+\/\d+|\d{1,8}[-/]?\d{1,8}|\d{3,}([/-]\d+)*)/)
          if (nextCell) {
            if (!invoice.header.invoiceNumber) {
              invoice.header.avoirNumber = nextCell[1]
            }
          }
        }
      }

      // MARCHE Nº detection (store as marketNumber)
      if (/MARCHE\s*[:º]?\s*/i.test(u) || /MARCHE Nº/i.test(u) || /MARCHE N/i.test(u)) {
        const m2 = c.match(/(\d+\/\d+|\d{3,}([/-]\d+)*)/)
        if (m2) invoice.header.marketNumber = m2[1]
        else {
          const possible = (row[j + 1] || "") + " " + (row[j + 2] || "")
          const m3 = possible.match(/(\d+\/\d+|\d{3,}([/-]\d+)*)/)
          if (m3) invoice.header.marketNumber = m3[1]
        }
      }

      // DECOMPTE presence and attempt to capture its number in same cell or adjacent
      if (/DECOMPTE/i.test(u)) {
        invoice.header.documentType = "I-14"
        const m = c.match(/DECOMPTE[^\d]*(\d{1,6})/i)
        if (m) invoice.header.decompteNumber = m[1]
        else {
          // try adjacent cells
          const nextCell = String(row[j + 1] || "").match(/(\d{1,6})/)
          if (nextCell) invoice.header.decompteNumber = nextCell[1]
        }
      }

      // Tunis le,DD/MM/YYYY
      if (/TUNIS LE[, ]*\d{1,2}\/\d{1,2}\/\d{4}/i.test(c)) {
        const match = c.match(/\d{1,2}\/\d{1,2}\/\d{4}/)
        if (match) invoice.header.tunisDate = match[0]
      }
    }
  }

  // 2) Extract client information from the Excel file
  invoice.client = invoice.client || {}

  // First, find the position of "MF:" marker
  let mfRow = -1
  let mfCol = -1

  // Look for MF marker in the document
  for (let i = 0; i < data.length; i++) {
    const row = data[i] || []
    for (let j = 0; j < row.length; j++) {
      const cell = cellText(row[j])
      const upperCell = up(cell)

      // Look for various MF indicators
      if (
        upperCell.includes("MF:") ||
        upperCell.includes("MATRICULE FISCAL") ||
        upperCell.includes("MATRICULEFISCALE") ||
        upperCell === "MF"
      ) {
        mfRow = i
        mfCol = j
        break
      }
    }
    if (mfRow !== -1) break
  }

  // If we found the MF marker
  if (mfRow !== -1 && mfCol !== -1) {
    // Extract client name - collect consecutive non-empty cells ABOVE the MF marker in the same column
    const clientNameParts = []
    let currentRow = mfRow - 1

    // Go up from MF marker collecting name parts
    while (currentRow >= 0) {
      const row = data[currentRow] || []
      if (row.length > mfCol && cellText(row[mfCol])) {
        const cell = cellText(row[mfCol])

        // Stop if we hit something that's not likely part of a name
        const upperCell = up(cell)
        if (
          upperCell.includes("BANQUE") ||
          upperCell.includes("RIB") ||
          upperCell.includes("ADRESSE") ||
          upperCell.includes("MATRICULE")
        ) {
          break
        }

        // Add to name parts
        clientNameParts.unshift(cell)
      } else {
        // Stop at empty cells between name parts
        if (clientNameParts.length > 0) break
      }
      currentRow--
    }

    // Combine the name parts
    if (clientNameParts.length > 0) {
      invoice.client.name = clientNameParts.join(" ").replace(/\s+/g, " ").trim()
    }

    // Extract MF value from the NEXT COLUMN (to the right)
    let mfValue = ""
    if (mfCol + 1 < (data[mfRow] || []).length) {
      mfValue = cellText(data[mfRow][mfCol + 1])
    }

    // If we didn't find it in the next column, check if it's in the same cell after "MF:"
    if (!mfValue) {
      const mfCell = cellText((data[mfRow] || [])[mfCol])
      const mfMatch = mfCell.match(/MF[:\s]*([A-Z0-9/]+)/i)
      if (mfMatch && mfMatch[1]) {
        mfValue = mfMatch[1]
      }
    }

    if (mfValue) {
      invoice.client.identifier = mfValue
    }

    // Extract address - look for "ADRESSE" marker near the MF section
    let addressRow = -1
    let addressCol = -1

    for (let i = Math.max(0, mfRow - 5); i < Math.min(data.length, mfRow + 5); i++) {
      const row = data[i] || []
      for (let j = 0; j < row.length; j++) {
        const cell = cellText(row[j])
        const upperCell = up(cell)

        if (upperCell.includes("ADRESSE") || upperCell.includes("ADDRESS")) {
          addressRow = i
          addressCol = j
          break
        }
      }
      if (addressRow !== -1) break
    }

    // Get address value from the next column
    if (addressRow !== -1 && addressCol !== -1 && addressCol + 1 < (data[addressRow] || []).length) {
      const addrValue = cellText(data[addressRow][addressCol + 1])
      if (addrValue) {
        invoice.client.address = addrValue

        // Try to extract city from address
        const cityMatch = addrValue.match(/([A-Za-z\u00C0-\u017F]+)$/)
        if (cityMatch) {
          invoice.client.city = cityMatch[0]
        }
      }
    }
  }

  // 3) Detect items start and extract line items (preserve original textual amounts)
  // Heuristic: first row with at least 4 columns and a numeric quantity in column index 3
  let itemsStart = -1
  for (let i = 0; i < data.length; i++) {
    const r = data[i] || []
    const qtyCandidate = String(r[3] !== undefined ? r[3] : "")
      .replace(/[^\d.,-]/g, "")
      .replace(",", ".")
    const qtyNum = Number.parseFloat(qtyCandidate)
    if (r.length >= 4 && !isNaN(qtyNum) && qtyNum > 0) {
      itemsStart = i
      break
    }
  }

  if (itemsStart > -1) {
    for (let i = itemsStart; i < data.length; i++) {
      const row = data[i] || []
      // Heuristic: expect at least two meaningful columns
      if (row.length < 2) continue
      const code = cellText(row[0])
      const desc = cellText(row[1])
      // capture raw text for qty/unit/total (preserve spaces, NBSP, separators)
      const qtyRaw = row[3] !== undefined ? String(row[3]).trim() : ""
      const unitPriceRaw = row[4] !== undefined ? String(row[4]).trim() : ""
      const totalPriceRaw = row[5] !== undefined ? String(row[5]).trim() : ""
      // numeric parsing only for logic checks (but we will not use it to format output)
      const qty =
        Number.parseFloat(
          String(qtyRaw)
            .replace(/[^\d.,-]/g, "")
            .replace(",", "."),
        ) || 0
      const unitPriceNum =
        Number.parseFloat(
          String(unitPriceRaw)
            .replace(/[^\d.,-]/g, "")
            .replace(",", "."),
        ) || 0
      const totalPriceNum =
        Number.parseFloat(
          String(totalPriceRaw)
            .replace(/[^\d.,-]/g, "")
            .replace(",", "."),
        ) || 0

      // Stop if row contains "TOTAL" and not a description
      const joinedUp = (row || []).join(" ").toUpperCase()
      if (joinedUp.includes("TOTAL") && !desc) break

      // If row looks like an item
      if ((code || desc) && qty > 0) {
        invoice.items.push({
          code: code || (invoice.items.length + 1).toString(),
          description: desc,
          unit: cellText(row[2]) || "U",
          quantity: qty,
          quantityRaw: qtyRaw,
          unitPrice: unitPriceNum,
          unitPriceRaw: unitPriceRaw,
          totalPrice: totalPriceNum,
          totalPriceRaw: totalPriceRaw,
        })
      }
    }
  }

  // 4) Extract totals: preserve raw strings exactly (do not normalize/remove spaces)
  const labelMap = {
    "TOTAL HORS TVA EN DINARS": { code: "autre", label: "TOTAL HORS TVA EN DINARS" },
    "80% DES FOURNITURES HORS TVA": { code: "autre", label: "80% DES FOURNITURES HORS TVA" },
    "PRESTATION ETUDES REALISES AUX PRIX DU MARCHE HORS TVA": {
      code: "autre",
      label: "PRESTATION ETUDES REALISES AUX PRIX DU MARCHE HORS TVA",
    },
    "REVISION DES PRIX I=0": { code: "autre", label: "REVISION DES PRIX I=0" },
    "SOUS TOTAL DE PRESTATION ETUDES REALISES HORS TVA": {
      code: "I-176",
      label: "SOUS TOTAL DE PRESTATION ETUDES REALISES HORS TVA",
    },
    "RECUPERATION D'AVANCE 15%": { code: "autre", label: "RECUPERATION D'AVANCE 15%" },
    "BASE TVA": { code: "BASE_TVA", label: "BASE TVA" },
    "RETENUE GARANTIE 10%": { code: "autre", label: "RETENUE GARANTIE 10%" },
    "TOTAL TTC": { code: "autre", label: "TOTAL TTC" },
    "19% TVA A PAYER": { code: "TVA_19", label: "19% TVA A PAYER" },
  }

  for (let i = 0; i < data.length; i++) {
    const row = data[i] || []
    const rowTextUpper = (row || []).join(" ").toUpperCase()
    const rowOriginal = (row || []).join(" ")

    Object.keys(labelMap).forEach((lbl) => {
      // Case-insensitive label detection
      if (rowTextUpper.includes(lbl.toUpperCase())) {
        // First, try to capture the amount specifically tied to the label, preserving spaces and separators
        const pattern = new RegExp(escapeRegex(lbl) + "[^0-9]*([0-9 \u00A0\u202F.,]+?)(?=s*TND|$)", "i")
        const anchored = rowOriginal.match(pattern)
        if (anchored) {
          invoice.totals[lbl] = anchored[1].trim()
        } else {
          // Fallback: look for the best number-like token before TND
          const beforeTnd = /TND/i.test(rowOriginal) ? rowOriginal.split(/TND/i)[0] : rowOriginal
          const reAll = /(\d{1,3}(?:[ \u00A0\u202F.,]\d{3})*(?:[.,]\d+)?)/g
          const matches = Array.from(beforeTnd.matchAll(reAll))
            .map((m) => m[1].trim())
            .filter(Boolean)
          if (matches.length) {
            const best = matches
              .map((tok) => {
                const hasSpaceGroup = /[ \u00A0\u202F]/.test(tok)
                const hasCommaDecimal = /,\d+$/.test(tok)
                const hasDotDecimal = /\.\d+$/.test(tok)
                const score =
                  hasSpaceGroup && (hasCommaDecimal || hasDotDecimal)
                    ? 3
                    : hasSpaceGroup || hasCommaDecimal || hasDotDecimal
                      ? 2
                      : 1
                return { tok, score, len: tok.length }
              })
              .sort((a, b) => b.score - a.score || b.len - a.len)[0].tok
            invoice.totals[lbl] = best
          }
        }
      }
    })

    // NET A PAYER (preserve raw)
    if (rowTextUpper.includes("NET A PAYER")) {
      const m = rowOriginal.match(/NET A PAYER[^\d]*([0-9 \u202F.,]+)/i)
      if (m) invoice.totals["NET A PAYER"] = m[1].trim()
    }
  }

  return invoice
}

export function generateElFatooraXML(
  data: InvoiceData,
  companyConfig: any,
  clientConfig: any,
  invoiceConfig: any,
): string {
  // helpers
  function esc(s: any): string {
    return s === undefined || s === null
      ? ""
      : String(s)
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;")
          .replace(/'/g, "&apos;")
  }

  function fmtAmount(v: any): string {
    if (v === undefined || v === null || String(v).trim() === "") return "0.000"
    let s = String(v).trim()

    // Remove TND (case insensitive)
    s = s.replace(/\bTND\b/gi, "").trim()

    // Identify potential decimal separator (last comma or dot)
    const lastComma = s.lastIndexOf(",")
    const lastDot = s.lastIndexOf(".")
    const decimalPos = Math.max(lastComma, lastDot)

    let integerPart: string, decimalPart: string

    if (decimalPos >= 0) {
      // Extract integer part (remove spaces and any remaining commas/dots)
      integerPart = s.substring(0, decimalPos).replace(/[ ,.]/g, "")
      decimalPart = s.substring(decimalPos + 1).replace(/[^0-9]/g, "")
      // Ensure decimal part has at least 3 digits
      decimalPart = decimalPart.padEnd(3, "0").substring(0, 3)
    } else {
      // No decimal separator found
      integerPart = s.replace(/[ ,.]/g, "")
      decimalPart = "000"
    }

    // Combine and ensure 3 decimal places
    const numericValue = Number.parseFloat(`${integerPart}.${decimalPart}`)
    return isNaN(numericValue) ? "0.000" : numericValue.toFixed(3)
  }

  function formatDateISO(d: string): string {
    return new Date(d).toISOString().slice(0, 10)
  }

  // gather form / extracted values
  const currency = invoiceConfig.currency || (data.header && data.header.currency) || "TND"
  const sellerId = companyConfig.senderIdentifier || ""
  const sellerName = companyConfig.companyName || ""
  const sellerAddress = companyConfig.address || ""
  const sellerCity = companyConfig.city || ""
  const sellerPostal = companyConfig.postalCode || ""

  // client: prefer form, else detected from extraction; if empty fallback to invoice number
  const clientIdForm = clientConfig.identifier
  const clientIdDetected = (data.client && data.client.identifier) || ""
  const invoiceNumber = invoiceConfig.invoiceNumber || (data.header && data.header.invoiceNumber) || ""
  const clientIdToUse = clientIdForm || clientIdDetected || invoiceNumber || "CLIENT000"

  const clientName = clientConfig.name || (data.client && data.client.name) || ""
  const clientAddress = clientConfig.address || (data.client && data.client.address) || ""
  const clientCity = clientConfig.city || (data.client && data.client.city) || ""
  const clientPostal = clientConfig.postalCode || (data.client && data.client.postalCode) || "0"

  // document type detection (Facture/Avoir/Default Décompte)
  // Default BGM DocumentType will be I-14 (Décompte) unless a Facture/Avoir is explicitly present
  let docType = "I-14"
  let refI89 = ""
  if (data.header && data.header.invoiceNumber && /FACTURE/i.test(data.raw.join(" "))) {
    docType = "I-11"
    refI89 = data.header.invoiceNumber
  } else if (data.header && data.header.avoirNumber && /AVOIR/i.test(data.raw.join(" "))) {
    docType = "I-12"
    refI89 = data.header.avoirNumber
  }
  const decompteNumber = (data.header && data.header.decompteNumber) || ""
  // Use the same source as Ref I-89 for DocumentIdentifier
  const documentIdentifier = refI89 || decompteNumber || invoiceNumber || ""

  // invoice date (form or extracted)
  const invoiceDate =
    (data.header && data.header.date) || invoiceConfig.invoiceDate || formatDateISO(new Date().toISOString())
  // tunis date to add I-31 if present
  const tunisDateRaw = (data.header && data.header.tunisDate) || ""
  // due date from form for I-32
  const dueDateISO = invoiceConfig.dueDate || ""

  // build amounts mapping according to your requested table (values preserved as raw strings)
  const amountEntries: Array<{ code: string; label: string; value: string }> = [] // each entry: { code, label, valueString }
  function pushAmount(code: string, label: string, valueString: any) {
    amountEntries.push({
      code: code,
      label: label || "",
      value: valueString === undefined || valueString === null ? "" : String(valueString),
    })
  }

  const totals = data.totals || {}

  function getTotalValue(label: string): string {
    // direct exact key
    if (Object.prototype.hasOwnProperty.call(totals, label)) return totals[label]
    // try uppercase keys
    const keys = Object.keys(totals || {})
    for (const k of keys) {
      if (k.toUpperCase().trim() === label.toUpperCase().trim()) return totals[k]
    }
    return ""
  }

  // populate mapping (preserve raw strings)
  pushAmount("autre", "TOTAL HORS TVA EN DINARS", getTotalValue("TOTAL HORS TVA EN DINARS"))
  pushAmount("autre", "80% DES FOURNITURES HORS TVA", getTotalValue("80% DES FOURNITURES HORS TVA"))
  pushAmount(
    "autre",
    "PRESTATION ETUDES REALISES AUX PRIX DU MARCHE HORS TVA",
    getTotalValue("PRESTATION ETUDES REALISES AUX PRIX DU MARCHE HORS TVA"),
  )
  pushAmount("autre", "REVISION DES PRIX I=0", getTotalValue("REVISION DES PRIX I=0"))
  pushAmount("I-176", "", getTotalValue("SOUS TOTAL DE PRESTATION ETUDES REALISES HORS TVA"))
  pushAmount("autre", "RECUPERATION D'AVANCE 15%", getTotalValue("RECUPERATION D'AVANCE 15%"))
  const baseTvaVal =
    getTotalValue("BASE TVA") || getTotalValue("PRESTATION ETUDES REALISES AUX PRIX DU MARCHE HORS TVA")
  pushAmount("I-177", "", baseTvaVal)
  pushAmount("I-182", "", baseTvaVal)
  pushAmount("autre", "RETENUE GARANTIE 10%", getTotalValue("RETENUE GARANTIE 10%"))
  pushAmount("autre", "TOTAL TTC", getTotalValue("TOTAL TTC"))
  const tva19Val = getTotalValue("19% TVA A PAYER") || getTotalValue("TVA") || ""
  pushAmount("I-178", "", tva19Val)
  pushAmount("I-181", "", tva19Val)
  pushAmount("I-180", "", getTotalValue("NET A PAYER") || "")

  const marche = (data.header && data.header.marketNumber) || ""
  // Extract long work description (for I-871) early so we can place it in Seller RffSection
  let specialText = ""
  ;(data.raw || []).forEach((line) => {
    if (/TRAVAUX DE GENIE CIVIL/i.test(line)) {
      if (!specialText) specialText = String(line).trim()
    }
  })

  // Now build XML string (TEIF root, header, body)
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n'
  xml += '<TEIF controlingAgency="TTN" version="1.8.8">\n'

  // InvoiceHeader
  xml += "  <InvoiceHeader>\n"
  xml += `    <MessageSenderIdentifier type="I-01">${esc(sellerId)}</MessageSenderIdentifier>\n`
  xml += `    <MessageRecieverIdentifier type="I-02">${esc(clientIdToUse)}</MessageRecieverIdentifier>\n`
  xml += "  </InvoiceHeader>\n"

  // InvoiceBody: Bgm
  xml += "  <InvoiceBody>\n"
  xml += "    <Bgm>\n"
  xml += `      <DocumentIdentifier>${esc(documentIdentifier)}</DocumentIdentifier>\n`
  xml += `      <DocumentType code="${esc(docType)}">${esc(getDocumentTypeDescription(docType))}</DocumentType>\n`
  xml += "    </Bgm>\n"

  // Date(s)
  if (tunisDateRaw) {
    const m = tunisDateRaw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/)
    if (m) {
      const d = String(m[1]).padStart(2, "0") + String(m[2]).padStart(2, "0") + String(m[3]).slice(-2)
      xml += "    <Dtm>\n      "
      xml += `        <DateText format="ddMMyy" functionCode="I-31">${esc(d)}</DateText>\n`
    }
  }
  // Add Due Date as I-32 if provided
  if (dueDateISO) {
    const ddObj = new Date(dueDateISO)
    const dd = String(ddObj.getDate()).padStart(2, "0")
    const mm = String(ddObj.getMonth() + 1).padStart(2, "0")
    const yy = String(ddObj.getFullYear()).slice(-2)
    const ddmmyy = dd + mm + yy

    xml += `        <DateText format="ddMMyy" functionCode="I-32">${esc(ddmmyy)}</DateText>\n`
    xml += "          </Dtm>\n"
  }

  // PartnerSection (Seller / Buyer)
  xml += "    <PartnerSection>\n"
  // Seller
  xml += '             <PartnerDetails functionCode="I-62">\n          <Nad>\n'
  xml += `            <PartnerIdentifier type="I-01">${esc(sellerId)}</PartnerIdentifier>\n`
  xml += `            <PartnerName nameType="Qualification">${esc(sellerName)}</PartnerName>\n`
  xml += '            <PartnerAdresses lang="fr">\n'
  xml += `              <AdressDescription/>\n`;
  xml += `              <Street/>\n`;
  xml += `              <CityName>${esc(sellerCity)}</CityName>\n`
  xml += `              <PostalCode>${esc(sellerPostal)}</PostalCode>\n`
  xml += `              <Country>TUN</Country>\n`
  xml += "            </PartnerAdresses>\n"
  xml += "          </Nad>\n"

  // Insert RffSection blocks after </Nad> (only for Seller functionCode I-62)
  if (decompteNumber) {
    xml += "          <RffSection>\n"
    xml += `            <Reference refID="I-86">${esc(decompteNumber)}</Reference>\n`
    xml += "          </RffSection>\n"
  }
  if (refI89) {
    xml += "          <RffSection>\n"
    xml += `            <Reference refID="I-89">${esc(refI89)}</Reference>\n`
    xml += "          </RffSection>\n"
  }
  // Always include I-87 (can be empty)
  xml += "          <RffSection>\n"
  xml += `            <Reference refID="I-87">${esc(marche)}</Reference>\n`
  xml += "          </RffSection>\n"
  /*
  if (specialText) {
    xml += "          <RffSection>\n"
    xml += `            <Reference refID="I-871">${esc(specialText)}</Reference>\n`
    xml += "          </RffSection>\n"
  }
    */
  xml += "        </PartnerDetails>\n    "

  // Buyer / Client
  xml += '             <PartnerDetails functionCode="I-64">\n          <Nad>\n'
  xml += `            <PartnerIdentifier type="I-01">${esc(clientIdToUse)}</PartnerIdentifier>\n`
  xml += `            <PartnerName nameType="Qualification">${esc(clientName)}</PartnerName>\n`
  xml += '            <PartnerAdresses lang="fr">\n'
  xml += `              <AdressDescription/>\n`;
  xml += `              <Street/>\n`;
  xml += `              <CityName>${esc(clientCity)}</CityName>\n`
  xml += `              <PostalCode>${esc(clientPostal)}</PostalCode>\n`
  xml += `              <Country>TUN</Country>\n`
  xml += "            </PartnerAdresses>\n"
  xml += "          </Nad>\n        </PartnerDetails>\n      "
  xml += "    </PartnerSection>\n"

  // Insert PytSection with fixed BIAT details
  xml += "    <PytSection>\n"
  xml += "      <PytSectionDetails>\n"
  xml += "        <Pyt>\n"
  xml += "          <PaymentTearmsTypeCode>I-114</PaymentTearmsTypeCode>\n"
  xml +=
    "          <PaymentTearmsDescription>Les banques sont priées de payer au RIB suivant: 08 032 01204 1003 4005 54.</PaymentTearmsDescription>\n"
  xml += "        </Pyt>\n"
  xml += "      </PytSectionDetails>\n"
  xml += "    </PytSection>\n"

  // LinSection (lines) — use raw strings where available; include both I-183 (unit) and I-171 (line total) when present
  if (Array.isArray(data.items) && data.items.length) {
    xml += "    <LinSection>\n"
    data.items.forEach((item, idx) => {
      xml += "      <Lin>\n"
      xml += `          <ItemIdentifier>${esc(item.code || idx + 1)}</ItemIdentifier>\n`
      xml += "        <LinImd>\n"
      xml += `          <ItemCode>${esc(item.code || idx + 1)}</ItemCode>\n`
      xml += `          <ItemDescription>${esc(item.description || "")}</ItemDescription>\n`
      xml += "        </LinImd>\n"
      if (item.quantity !== undefined && item.quantity !== null && item.quantity !== "") {
        xml += "        <LinQty>\n"
        // preserve raw quantity when present
        const qtyDisplay = item.quantityRaw && String(item.quantityRaw).trim() !== "" ? item.quantityRaw : item.quantity
        xml += `          <Quantity measurementUnit="${esc(item.unit || "EA")}">${esc(String(qtyDisplay))}</Quantity>\n`
        xml += "        </LinQty>\n"
      }
       xml += '        <LinTax>\n';
            xml += `          <TaxTypeName code="I-1602">TVA</TaxTypeName>\n`;
            xml += `            <TaxDetails>\n`;
            xml += `            <TaxRate>19</TaxRate>\n`;
            xml += '          </TaxDetails>\n';
            xml += '        </LinTax>\n';
      // include unit price I-183 when available (preserve raw)
      if (item.unitPriceRaw !== undefined && item.unitPriceRaw !== null && String(item.unitPriceRaw).trim() !== "") {
        xml += "        <LinMoa>\n"
        xml += "        <MoaDetails>\n"
        xml += `          <Moa amountTypeCode="I-183" currencyCodeList="ISO_4217">\n`
        xml += `            <Amount currencyIdentifier="${esc(currency)}">${esc(fmtAmount(item.unitPriceRaw))}</Amount>\n`
        xml += "          </Moa>\n"
        xml += "        </MoaDetails>\n"
      }
      // include line total I-171 when available (preserve raw)
      if (item.totalPriceRaw !== undefined && item.totalPriceRaw !== null && String(item.totalPriceRaw).trim() !== "") {
        xml += "        <MoaDetails>\n"
        xml += `          <Moa amountTypeCode="I-171" currencyCodeList="ISO_4217">\n`
        xml += `            <Amount currencyIdentifier="${esc(currency)}">${esc(fmtAmount(item.totalPriceRaw))}</Amount>\n`
        xml += "          </Moa>\n"
        xml += "        </MoaDetails>\n"
        xml += "        </LinMoa>\n"
      }
      xml += "      </Lin>\n"
    })
    xml += "    </LinSection>\n"
  }

  // InvoiceMoa: each mapped amount separately (including 'autre' with label attr)
  
  xml += "    <InvoiceMoa>\n"
  amountEntries.forEach((entry) => {
    const code = entry.code //|| "autre"
     if (code === "autre") {
    return; // exits this iteration
  }
    const labelAttr = code === "autre" && entry.label ? ` label="${esc(entry.label)}"` : ""
    xml += "      <AmountDetails>\n"
    xml += `        <Moa amountTypeCode="${esc(code)}"${labelAttr} currencyCodeList="ISO_4217">\n`
    xml += `          <Amount currencyIdentifier="${esc(currency)}">${esc(fmtAmount(entry.value))}</Amount>\n`
    xml += "        </Moa>\n"
    xml += "      </AmountDetails>\n"
  })
  xml += "    </InvoiceMoa>\n"

  // InvoiceTax
  const hasBase = amountEntries.some((e) => e.code === "I-177")
  const hasTax = amountEntries.some((e) => e.code === "I-178")
  if (hasBase || hasTax) {
    xml += "    <InvoiceTax>\n      <InvoiceTaxDetails>\n        <Tax>\n"
    xml += '          <TaxTypeName code="I-1602">TVA</TaxTypeName>\n'
    xml += "          <TaxDetails>\n"
    xml += "            <TaxRate>19.0</TaxRate>\n"
    xml += "          </TaxDetails>\n"
    xml += "        </Tax>\n"
    const baseEntry = amountEntries.find((e) => e.code === "I-177")
    if (baseEntry) {
      xml += "        <AmountDetails>\n"
      xml += '          <Moa amountTypeCode="I-177" currencyCodeList="ISO_4217">\n'
      xml += `            <Amount currencyIdentifier="TND">${esc(fmtAmount(baseEntry.value))}</Amount>\n`
      xml += "          </Moa>\n"
      xml += "        </AmountDetails>\n"
    }
    const taxEntry = amountEntries.find((e) => e.code === "I-178")
    if (taxEntry) {
      xml += "        <AmountDetails>\n"
      xml += '          <Moa amountTypeCode="I-178" currencyCodeList="ISO_4217">\n'
      xml += `            <Amount currencyIdentifier="TND">${esc(fmtAmount(taxEntry.value))}</Amount>\n`
      xml += "          </Moa>\n"
      xml += "        </AmountDetails>\n"
    }
    xml += "      </InvoiceTaxDetails>\n    </InvoiceTax>\n"
  }

  // OtherData: include any remaining small header/client fields that were not mapped
  if (data.header) {
    Object.keys(data.header).forEach((k) => {
      if (
        [
          "invoiceNumber",
          "date",
          "documentType",
          "marketNumber",
          "tunisDate",
          "decompteNumber",
          "avoirNumber",
        ].includes(k)
      )
        return
      const v = data.header[k as keyof typeof data.header]
      xml += `    <OtherData label="${esc(k)}">${esc(v)}</OtherData>\n`
    })
  }

  xml += "  </InvoiceBody>\n"
  xml += "</TEIF>\n"
  return xml
}

function getDocumentTypeDescription(code: string): string {
  const map: Record<string, string> = {
    "I-11": "Facture",
    "I-12": "Avoir",
    "I-14": "Décompte",
    "I-87": "Marche",
  }
  return map[code] || "Document"
}
