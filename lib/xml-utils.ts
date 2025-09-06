// XML processing utilities for El Fatoora TEIF format

export interface InvoiceLineItem {
  description: string
  quantity: number
  unitPrice: number
  total: number
  vatRate?: number
  vatAmount?: number
}

export interface InvoiceData {
  invoiceNumber: string
  invoiceDate: string
  dueDate: string
  currency: string
  subtotal: number
  vatTotal: number
  total: number
  lineItems: InvoiceLineItem[]
  clientInfo: {
    identifier: string
    name: string
    address: string
    city: string
    postalCode: string
  }
}

export function generateTEIFXML(
  invoiceData: InvoiceData,
  companyConfig: any,
  clientConfig: any,
  invoiceConfig: any,
): string {
  const currentDateTime = new Date().toISOString()

  return `<?xml version="1.0" encoding="UTF-8"?>
<TEIF xmlns="http://www.tunisie.gov.tn/TEIF/1.0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.tunisie.gov.tn/TEIF/1.0 TEIF.xsd">
  <DocumentHeader>
    <DocumentType>01</DocumentType>
    <DocumentTypeVersion>1.0</DocumentTypeVersion>
    <ID>${invoiceData.invoiceNumber}</ID>
    <UUID>${generateUUID()}</UUID>
    <IssueDate>${invoiceData.invoiceDate}</IssueDate>
    <IssueTime>${currentDateTime.split("T")[1].split(".")[0]}</IssueTime>
    <DocumentCurrencyCode>${invoiceData.currency}</DocumentCurrencyCode>
  </DocumentHeader>
  
  <AccountingSupplierParty>
    <Party>
      <PartyIdentification>
        <ID schemeID="TN:RNE">${companyConfig.senderIdentifier}</ID>
      </PartyIdentification>
      <PartyName>
        <Name>${companyConfig.companyName}</Name>
      </PartyName>
      <PostalAddress>
        <StreetName>${companyConfig.address}</StreetName>
        <CityName>${companyConfig.city}</CityName>
        <PostalZone>${companyConfig.postalCode}</PostalZone>
        <Country>
          <IdentificationCode>TN</IdentificationCode>
        </Country>
      </PostalAddress>
    </Party>
  </AccountingSupplierParty>
  
  <AccountingCustomerParty>
    <Party>
      <PartyIdentification>
        <ID schemeID="TN:RNE">${clientConfig.identifier}</ID>
      </PartyIdentification>
      <PartyName>
        <Name>${clientConfig.name}</Name>
      </PartyName>
      <PostalAddress>
        <StreetName>${clientConfig.address}</StreetName>
        <CityName>${clientConfig.city}</CityName>
        <PostalZone>${clientConfig.postalCode}</PostalZone>
        <Country>
          <IdentificationCode>TN</IdentificationCode>
        </Country>
      </PostalAddress>
    </Party>
  </AccountingCustomerParty>
  
  <PaymentMeans>
    <PaymentMeansCode>30</PaymentMeansCode>
    <PaymentDueDate>${invoiceData.dueDate}</PaymentDueDate>
  </PaymentMeans>
  
  <TaxTotal>
    <TaxAmount currencyID="${invoiceData.currency}">${invoiceData.vatTotal.toFixed(3)}</TaxAmount>
    <TaxSubtotal>
      <TaxableAmount currencyID="${invoiceData.currency}">${invoiceData.subtotal.toFixed(3)}</TaxableAmount>
      <TaxAmount currencyID="${invoiceData.currency}">${invoiceData.vatTotal.toFixed(3)}</TaxAmount>
      <TaxCategory>
        <ID>S</ID>
        <Percent>19.000</Percent>
        <TaxScheme>
          <ID>VAT</ID>
        </TaxScheme>
      </TaxCategory>
    </TaxSubtotal>
  </TaxTotal>
  
  <LegalMonetaryTotal>
    <LineExtensionAmount currencyID="${invoiceData.currency}">${invoiceData.subtotal.toFixed(3)}</LineExtensionAmount>
    <TaxExclusiveAmount currencyID="${invoiceData.currency}">${invoiceData.subtotal.toFixed(3)}</TaxExclusiveAmount>
    <TaxInclusiveAmount currencyID="${invoiceData.currency}">${invoiceData.total.toFixed(3)}</TaxInclusiveAmount>
    <PayableAmount currencyID="${invoiceData.currency}">${invoiceData.total.toFixed(3)}</PayableAmount>
  </LegalMonetaryTotal>
  
  ${invoiceData.lineItems
    .map(
      (item, index) => `
  <InvoiceLine>
    <ID>${index + 1}</ID>
    <InvoicedQuantity unitCode="C62">${item.quantity}</InvoicedQuantity>
    <LineExtensionAmount currencyID="${invoiceData.currency}">${item.total.toFixed(3)}</LineExtensionAmount>
    <Item>
      <Name>${item.description}</Name>
    </Item>
    <Price>
      <PriceAmount currencyID="${invoiceData.currency}">${item.unitPrice.toFixed(3)}</PriceAmount>
    </Price>
  </InvoiceLine>`,
    )
    .join("")}
  
</TEIF>`
}

function generateUUID(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c == "x" ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

export function validateTEIFXML(xmlContent: string): { isValid: boolean; errors: string[] } {
  const errors: string[] = []

  try {
    const parser = new DOMParser()
    const xmlDoc = parser.parseFromString(xmlContent, "text/xml")

    // Check for parsing errors
    const parseError = xmlDoc.getElementsByTagName("parsererror")
    if (parseError.length > 0) {
      errors.push("XML parsing error: Invalid XML structure")
      return { isValid: false, errors }
    }

    // Check for required TEIF elements
    const requiredElements = [
      "DocumentHeader",
      "AccountingSupplierParty",
      "AccountingCustomerParty",
      "LegalMonetaryTotal",
    ]

    for (const element of requiredElements) {
      if (!xmlDoc.getElementsByTagName(element).length) {
        errors.push(`Missing required element: ${element}`)
      }
    }

    return { isValid: errors.length === 0, errors }
  } catch (error) {
    errors.push(`Validation error: ${error instanceof Error ? error.message : "Unknown error"}`)
    return { isValid: false, errors }
  }
}
