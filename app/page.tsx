"use client"

import type React from "react"
import { useState, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Badge } from "@/components/ui/badge"
import { extractInvoiceInfo, generateElFatooraXML, type InvoiceData } from "@/lib/conversion-utils"
import { useStatusManager } from "@/components/status-manager"
import {
  createError,
  ERROR_CODES,
  validateRequiredFields,
  validateFileSize,
  validateFileType,
  validateDateFormat,
  checkBrowserSupport,
  withRetry,
  logError,
  getErrorDetails,
} from "@/lib/error-utils"

function ElFatooraAppContent() {
  const [activeTab, setActiveTab] = useState("convert")
  const [invoiceData, setInvoiceData] = useState<InvoiceData | null>(null)
  const [generatedXML, setGeneratedXML] = useState("")
  const [signedXML, setSignedXML] = useState("")
  const [isProcessing, setIsProcessing] = useState(false)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const xmlFileInputRef = useRef<HTMLInputElement>(null)
  const statusManager = useStatusManager()

  // Company configuration
  const [companyConfig, setCompanyConfig] = useState({
    senderIdentifier: "0886901CAM000",
    companyName: "TUNIBER INGENIERIE & CONSTRUCTION",
    address: "67,rue alain savary immeuble sopivel 6 eme etage",
    city: "Tunis",
    postalCode: "1082",
  })

  // Client configuration
  const [clientConfig, setClientConfig] = useState({
    identifier: "",
    name: "",
    address: "",
    city: "",
    postalCode: "",
  })

  // Invoice configuration
  const [invoiceConfig, setInvoiceConfig] = useState({
    invoiceNumber: "",
    invoiceDate: new Date().toISOString().split("T")[0],
    dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
    currency: "TND",
  })

  // Enhanced file upload with comprehensive error handling
  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return

    const loadingId = statusManager.showLoading("Processing file...", {
      title: "File Upload",
    })

    try {
      // Validate file
      validateFileSize(file, 10) // 10MB limit
      validateFileType(file, [".xlsx", ".xls", ".csv"])

      if (file.size === 0) {
        throw createError(
          ERROR_CODES.FILE_EMPTY,
          "The selected file is empty",
          "Please choose a file that contains data.",
        )
      }

      setIsProcessing(true)
      statusManager.updateMessage(loadingId, { message: "Reading file content..." })

      const fileName = file.name.toLowerCase()
      let data: any[][]

      if (fileName.endsWith(".csv")) {
        const text = await file.text()
        const Papa = (window as any).Papa
        if (!Papa) {
          throw createError(
            ERROR_CODES.PARSER_NOT_LOADED,
            "CSV parser not loaded",
            "Please refresh the page and try again. If the problem persists, check your internet connection.",
          )
        }

        statusManager.updateMessage(loadingId, { message: "Parsing CSV data..." })
        const result = Papa.parse(text, { header: false, skipEmptyLines: true })

        if (result.errors && result.errors.length > 0) {
          throw createError(
            ERROR_CODES.FILE_CORRUPTED,
            "CSV file contains errors",
            `Parsing errors: ${result.errors.map((e: any) => e.message).join(", ")}`,
            { errors: result.errors },
          )
        }

        data = result.data
      } else if (fileName.endsWith(".xlsx") || fileName.endsWith(".xls")) {
        const XLSX = (window as any).XLSX
        if (!XLSX) {
          throw createError(
            ERROR_CODES.PARSER_NOT_LOADED,
            "Excel parser not loaded",
            "Please refresh the page and try again. If the problem persists, check your internet connection.",
          )
        }

        statusManager.updateMessage(loadingId, { message: "Reading Excel file..." })
        const arrayBuffer = await file.arrayBuffer()

        try {
          const workbook = XLSX.read(new Uint8Array(arrayBuffer), { type: "array" })
          if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
            throw createError(
              ERROR_CODES.FILE_CORRUPTED,
              "Excel file contains no sheets",
              "Please check that the file is not corrupted.",
            )
          }

          const firstSheet = workbook.Sheets[workbook.SheetNames[0]]
          data = XLSX.utils.sheet_to_json(firstSheet, { header: 1, raw: false })
        } catch (xlsxError) {
          throw createError(
            ERROR_CODES.FILE_CORRUPTED,
            "Failed to read Excel file",
            "The file may be corrupted or in an unsupported format. Please try saving it as a new Excel file.",
            { originalError: xlsxError },
          )
        }
      } else {
        throw createError(
          ERROR_CODES.FILE_INVALID_FORMAT,
          "Unsupported file format",
          "Please upload a CSV or Excel file",
        )
      }

      if (!data || data.length === 0) {
        throw createError(
          ERROR_CODES.FILE_EMPTY,
          "File contains no data",
          "Please choose a file that contains invoice data.",
        )
      }

      statusManager.updateMessage(loadingId, { message: "Extracting invoice information..." })

      const extractedData = extractInvoiceInfo(data)

      // Validate extracted data
      if (!extractedData.items || extractedData.items.length === 0) {
        statusManager.showWarning("No invoice items found in the file", {
          title: "Data Extraction Warning",
          details:
            "The file was processed but no invoice line items were detected. Please check that your file contains properly formatted invoice data.",
        })
      }

      setInvoiceData(extractedData)

      // Auto-populate form fields
      if (extractedData.header.invoiceNumber) {
        setInvoiceConfig((prev) => ({ ...prev, invoiceNumber: extractedData.header.invoiceNumber ||  "" }))
      }
      if (extractedData.header.avoirNumber) {
        setInvoiceConfig((prev) => ({ ...prev, invoiceNumber: extractedData.header.avoirNumber ||  "" }))
      }
      if (extractedData.client.identifier) {
        setClientConfig((prev) => ({ ...prev, identifier: extractedData.client.identifier || "" }))
      }
      if (extractedData.client.name) {
        setClientConfig((prev) => ({ ...prev, name: extractedData.client.name || "" }))
      }
      if (extractedData.client.address) {
        setClientConfig((prev) => ({ ...prev, address: extractedData.client.address || "" }))
      }
      if (extractedData.client.city) {
        setClientConfig((prev) => ({ ...prev, city: extractedData.client.city || "" }))
      }

      statusManager.removeMessage(loadingId)
      statusManager.showSuccess("File processed successfully!", {
        title: "File Upload Complete",
        details: `Extracted ${extractedData.items.length} items and ${Object.keys(extractedData.totals).length} totals from ${file.name}`,
      })
    } catch (error: any) {
      statusManager.removeMessage(loadingId)
      const errorDetails = getErrorDetails(error)
      logError(error, { fileName: file.name, fileSize: file.size })

      statusManager.showError(errorDetails.message, {
        title: "File Processing Failed",
        details: errorDetails.details,
        actions: [
          {
            label: "Try Again",
            action: () => {
              if (fileInputRef.current) {
                fileInputRef.current.value = ""
                fileInputRef.current.click()
              }
            },
          },
        ],
      })
    } finally {
      setIsProcessing(false)
    }
  }

  // Enhanced XML generation with validation
  const generateXML = () => {
    try {
      if (!invoiceData) {
        throw createError(
          ERROR_CODES.DATA_EXTRACTION_FAILED,
          "No invoice data available",
          "Please upload and process a file first.",
        )
      }

      // Validate required fields
      validateRequiredFields(companyConfig, ["senderIdentifier", "companyName"])
      validateDateFormat(invoiceConfig.invoiceDate, "Invoice Date")
      validateDateFormat(invoiceConfig.dueDate, "Due Date")

      if (!invoiceConfig.invoiceNumber.trim()) {
        throw createError(
          ERROR_CODES.INVOICE_NUMBER_MISSING,
          "Invoice number is required",
          "Please enter an invoice number or ensure it was extracted from the uploaded file.",
        )
      }

      const loadingId = statusManager.showLoading("Generating XML...", {
        title: "XML Generation",
      })

      try {
        const xml = generateElFatooraXML(invoiceData, companyConfig, clientConfig, invoiceConfig)
        setGeneratedXML(xml)

        statusManager.removeMessage(loadingId)
        statusManager.showSuccess("XML generated successfully!", {
          title: "Generation Complete",
          actions: [
            {
              label: "Proceed to Sign",
              action: () => setActiveTab("sign"),
            },
          ],
        })

        setActiveTab("sign")
      } catch (xmlError) {
        statusManager.removeMessage(loadingId)
        throw createError(
          ERROR_CODES.XML_GENERATION_FAILED,
          "Failed to generate XML",
          "There was an error creating the TEIF XML structure. Please check your data and try again.",
          { originalError: xmlError },
        )
      }
    } catch (error: any) {
      const errorDetails = getErrorDetails(error)
      logError(error, { invoiceData, companyConfig, clientConfig, invoiceConfig })

      statusManager.showError(errorDetails.message, {
        title: "XML Generation Failed",
        details: errorDetails.details,
      })
    }
  }

  // Enhanced XML file upload
  const handleXMLFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return

    try {
      validateFileType(file, [".xml"])
      validateFileSize(file, 5) // 5MB limit for XML files

      const xml = await file.text()

      if (!xml.trim()) {
        throw createError(ERROR_CODES.FILE_EMPTY, "XML file is empty", "Please choose a valid XML file.")
      }

      // Basic XML validation
      if (!xml.includes("<TEIF") && !xml.includes("<?xml")) {
        throw createError(
          ERROR_CODES.XML_INVALID_STRUCTURE,
          "Invalid XML format",
          "The file does not appear to be a valid XML document.",
        )
      }

      setGeneratedXML(xml)
      statusManager.showSuccess(`Loaded XML file "${file.name}"`, {
        title: "XML File Loaded",
      })
    } catch (error: any) {
      const errorDetails = getErrorDetails(error)
      logError(error, { fileName: file.name })

      statusManager.showError(errorDetails.message, {
        title: "XML File Load Failed",
        details: errorDetails.details,
      })
    }
  }

  // Enhanced signing with comprehensive error handling and retry logic
  const signXML = async () => {
    if (!generatedXML) {
      statusManager.showError("No XML available to sign", {
        title: "Signing Failed",
      })
      return
    }

    let loadingId: string | undefined

    try {
      // Check browser support
      checkBrowserSupport()

      setIsProcessing(true)
      loadingId = statusManager.showLoading("Starting signing process...", {
        title: "Digital Signature",
        persistent: true,
      })

      // Step 1: Get certificate from NexU with retry
      statusManager.updateMessage(loadingId, {
        message: "Connecting to NexU/TunSign...",
        progress: 10,
      })

      const certResult = await withRetry(
        async () => {
          const response = await fetch("http://localhost:9795/rest/certificates", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          })

          if (!response.ok) {
            throw createError(
              ERROR_CODES.NEXU_CONNECTION_FAILED,
              "Cannot reach NexU/TunSign",
              "Please ensure NexU or TunSign is running on port 9795 and try again.",
            )
          }

          return response.json()
        },
        3,
        (attempt, error) => {
          statusManager.updateMessage(loadingId!, {
            message: `Retrying connection to NexU... (attempt ${attempt}/3)`,
          })
        },
      )

      if (!certResult.success || !certResult.response) {
        throw createError(
          ERROR_CODES.CERTIFICATE_NOT_FOUND,
          "No certificate available",
          "Please ensure your smart card or token is connected and contains a valid certificate.",
        )
      }

      const tokenId = certResult.response.tokenId.id
      const keyId = certResult.response.keyId
      const certB64 = certResult.response.certificate
      const certificateChain = certResult.response.certificateChain || [certB64]

      statusManager.updateMessage(loadingId, {
        message: "Processing certificate information...",
        progress: 25,
      })

      // Step 2: Get certificate SHA-1 digest
      const certBytes = Uint8Array.from(atob(certB64), (c) => c.charCodeAt(0))
      const certHash = await crypto.subtle.digest("SHA-1", certBytes)
      const certSha1B64 = btoa(String.fromCharCode(...new Uint8Array(certHash)))

      // Step 3: Get issuer serial from our API with retry
      const issuerResult = await withRetry(async () => {
        const response = await fetch("/api/issuer-serial", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ certificate: certB64 }),
        })

        if (!response.ok) {
          throw createError(ERROR_CODES.API_ERROR, "Backend API error", "Failed to process certificate information.")
        }

        const result = await response.json()
        if (result.error) {
          throw createError(ERROR_CODES.API_ERROR, `Certificate processing error: ${result.error}`)
        }
        return result
      })

      statusManager.updateMessage(loadingId, {
        message: "Building signature properties...",
        progress: 40,
      })

      // Step 4: Build and canonicalize SignedProperties
      const signingTime = new Date().toISOString()
      const signedPropsXml = buildSignedProperties(certSha1B64, issuerResult.issuerSerialBase64, signingTime)

      const spResult = await withRetry(async () => {
        const response = await fetch("/api/canonicalize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ xml: signedPropsXml }),
        })

        if (!response.ok) {
          throw createError(ERROR_CODES.CANONICALIZATION_FAILED, "Canonicalization service error")
        }

        const result = await response.json()
        if (result.error) {
          throw createError(
            ERROR_CODES.CANONICALIZATION_FAILED,
            `SignedProperties canonicalization error: ${result.error}`,
          )
        }
        return result
      })

      statusManager.updateMessage(loadingId, {
        message: "Canonicalizing document...",
        progress: 55,
      })

      // Step 5: Canonicalize document
      const docResult = await withRetry(async () => {
        const response = await fetch("/api/canonicalize-document", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ xml: generatedXML }),
        })

        if (!response.ok) {
          throw createError(ERROR_CODES.CANONICALIZATION_FAILED, "Document canonicalization service error")
        }

        const result = await response.json()
        if (result.error) {
          throw createError(ERROR_CODES.CANONICALIZATION_FAILED, `Document canonicalization error: ${result.error}`)
        }
        return result
      })

      statusManager.updateMessage(loadingId, {
        message: "Preparing signature information...",
        progress: 70,
      })

      // Step 6: Build and canonicalize SignedInfo
      const signedInfoXml = buildSignedInfo(docResult.digestSha256, spResult.digestSha256)

      const siResult = await withRetry(async () => {
        const response = await fetch("/api/canonicalize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ xml: signedInfoXml }),
        })

        if (!response.ok) {
          throw createError(ERROR_CODES.CANONICALIZATION_FAILED, "SignedInfo canonicalization service error")
        }

        const result = await response.json()
        if (result.error) {
          throw createError(ERROR_CODES.CANONICALIZATION_FAILED, `SignedInfo canonicalization error: ${result.error}`)
        }
        return result
      })

      statusManager.updateMessage(loadingId, {
        message: "Signing with digital certificate...",
        progress: 85,
      })

      // Step 7: Sign with NexU
      const signedInfoB64 = btoa(unescape(encodeURIComponent(siResult.canonical)))

      const signResult = await withRetry(async () => {
        const response = await fetch("http://localhost:9795/rest/sign", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tokenId: { id: tokenId },
            keyId: keyId,
            toBeSigned: { bytes: signedInfoB64 },
            digestAlgorithm: "SHA256",
          }),
        })

        if (!response.ok) {
          throw createError(ERROR_CODES.SIGNING_FAILED, "NexU signing request failed")
        }

        const result = await response.json()
        if (!result.success || !result.response?.signatureValue) {
          throw createError(
            ERROR_CODES.SIGNING_FAILED,
            "Digital signature failed",
            result.error || "The signing operation was not successful. Please check your certificate and try again.",
          )
        }
        return result
      }, 2) // Only 2 retries for signing

      statusManager.updateMessage(loadingId, {
        message: "Finalizing signed document...",
        progress: 95,
      })

      // Step 8: Build final signature with certificate chain
      const finalSignature = buildCompleteSignature(
        signedInfoXml,
        signResult.response.signatureValue,
        certB64,
        signedPropsXml,
      )
      const finalXml = generatedXML.replace(/<\/TEIF>/i, finalSignature + "</TEIF>")

      setSignedXML(finalXml)

      statusManager.removeMessage(loadingId)
      statusManager.showSuccess("XML signed successfully!", {
        title: "Digital Signature Complete",
        details: "Your TEIF XML has been digitally signed and is ready for El Fatoora submission.",
        actions: [
          {
            label: "Download Signed XML",
            action: () => downloadFile("teif_signed.xml", finalXml),
          },
        ],
      })
    } catch (error: any) {
      if (loadingId) {
        statusManager.removeMessage(loadingId)
      }

      const errorDetails = getErrorDetails(error)
      logError(error, { hasXML: !!generatedXML })

      statusManager.showError(errorDetails.message, {
        title: "Digital Signature Failed",
        details: errorDetails.details,
        actions: [
          {
            label: "Try Again",
            action: () => signXML(),
          },
        ],
      })
    } finally {
      setIsProcessing(false)
    }
  }

  const buildSignedInfo = (documentDigest: string, signedPropsDigest: string): string => {
    return `<ds:SignedInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#">
<ds:CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>
<ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"/>
<ds:Reference Id="r-id-frs" Type="" URI="">
<ds:Transforms>
<ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116">
<ds:XPath>not(ancestor-or-self::ds:Signature)</ds:XPath>
</ds:Transform>
<ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116">
<ds:XPath>not(ancestor-or-self::RefTtnVal)</ds:XPath>
</ds:Transform>
<ds:Transform Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>
</ds:Transforms>
<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>
<ds:DigestValue>${documentDigest}</ds:DigestValue>
</ds:Reference>
<ds:Reference Type="http://uri.etsi.org/01903#SignedProperties" URI="#xades-SigFrs">
<ds:Transforms>
<ds:Transform Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>
</ds:Transforms>
<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>
<ds:DigestValue>${signedPropsDigest}</ds:DigestValue>
</ds:Reference>
</ds:SignedInfo>`
  }

  const buildSignedProperties = (certDigest: string, issuerSerial: string, signingTime: string): string => {
    return `<xades:SignedProperties xmlns:xades="http://uri.etsi.org/01903/v1.3.2#" Id="xades-SigFrs">
<xades:SignedSignatureProperties>
<xades:SigningTime>${signingTime}</xades:SigningTime>
<xades:SigningCertificateV2>
<xades:Cert>
<xades:CertDigest>
<ds:DigestMethod xmlns:ds="http://www.w3.org/2000/09/xmldsig#" Algorithm="http://www.w3.org/2000/09/xmldsig#sha1"/>
<ds:DigestValue xmlns:ds="http://www.w3.org/2000/09/xmldsig#">${certDigest}</ds:DigestValue>
</xades:CertDigest>
<xades:IssuerSerialV2>${issuerSerial}</xades:IssuerSerialV2>
</xades:Cert>
</xades:SigningCertificateV2>
<xades:SignaturePolicyIdentifier>
<xades:SignaturePolicyId>
<xades:SigPolicyId>
<xades:Identifier Qualifier="OIDasURN">urn:2.16.788.1.2.1</xades:Identifier>
<xades:Description>Politique de signature de la facture electronique</xades:Description>
</xades:SigPolicyId>
<xades:SigPolicyHash>
<ds:DigestMethod xmlns:ds="http://www.w3.org/2000/09/xmldsig#" Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>
<ds:DigestValue xmlns:ds="http://www.w3.org/2000/09/xmldsig#">dJfuvjtlkeBfLBKUf142staW57x6LpSKGIfzWvohY3E=</ds:DigestValue>
</xades:SigPolicyHash>
<xades:SigPolicyQualifiers>
<xades:SigPolicyQualifier>
<xades:SPURI>http://www.tradenet.com.tn/portal/telechargerTelechargement?lien=Politique_de_Signature_de_la_facture_electronique.pdf</xades:SPURI>
</xades:SigPolicyQualifier>
</xades:SigPolicyQualifiers>
</xades:SignaturePolicyId>
</xades:SignaturePolicyIdentifier>
<xades:SignerRoleV2>
<xades:ClaimedRoles>
<xades:ClaimedRole>Fournisseur</xades:ClaimedRole>
</xades:ClaimedRoles>
</xades:SignerRoleV2>
</xades:SignedSignatureProperties>
<xades:SignedDataObjectProperties>
<xades:DataObjectFormat ObjectReference="#r-id-frs">
<xades:MimeType>application/octet-stream</xades:MimeType>
</xades:DataObjectFormat>
</xades:SignedDataObjectProperties>
</xades:SignedProperties>`
  }

  const buildCompleteSignature = (
    signedInfoXml: string,
    signatureValue: string,
    certificate: string,
    signedPropsXml: string,
  ): string => {
    return `<ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#" Id="SigFrs">
${signedInfoXml}
<ds:SignatureValue Id="value-SigFrs">${signatureValue}</ds:SignatureValue>
<ds:KeyInfo>
<ds:X509Data>
<ds:X509Certificate>${certificate}</ds:X509Certificate>
</ds:X509Data>
</ds:KeyInfo>
<ds:Object>
<xades:QualifyingProperties xmlns:xades="http://uri.etsi.org/01903/v1.3.2#" Target="#SigFrs">
${signedPropsXml}
</xades:QualifyingProperties>
</ds:Object>
</ds:Signature>`
  }

  const downloadFile = (filename: string, content: string) => {
    try {
      const blob = new Blob([content], { type: "application/xml" })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)

      statusManager.showSuccess(`${filename} downloaded successfully!`, {
        title: "Download Complete",
      })
    } catch (error) {
      statusManager.showError("Failed to download file", {
        title: "Download Error",
        details: "There was an error creating the download. Please try again.",
      })
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 p-4">
      <div className="max-w-6xl mx-auto">
        <Card className="shadow-lg">
          {/* Header */}
          <CardHeader className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white">
            <CardTitle className="text-3xl font-bold">El Fatoora TEIF Manager</CardTitle>
            <CardDescription className="text-blue-100">
              Convert Excel/CSV to TEIF XML and digitally sign for El Fatoora compliance
            </CardDescription>
          </CardHeader>

          {/* Status Manager */}
          {statusManager.renderMessages()}

          {/* Navigation Tabs */}
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="grid w-full grid-cols-2 mx-6 mt-6">
              <TabsTrigger value="convert">Convert to XML</TabsTrigger>
              <TabsTrigger value="sign">Digital Signature</TabsTrigger>
            </TabsList>

            <div className="p-6">
              <TabsContent value="convert" className="space-y-8">
                {/* File Upload Section */}
                <Card>
                  <CardHeader>
                    <CardTitle>Upload Invoice File</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="border-2 border-dashed border-gray-300 rounded-lg p-8 text-center hover:border-blue-400 transition-colors">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".xlsx,.xls,.csv"
                        onChange={handleFileUpload}
                        className="hidden"
                        disabled={isProcessing}
                      />
                      <div className="space-y-4">
                        <div className="text-4xl text-gray-400">📄</div>
                        <div>
                          <p className="text-lg font-medium text-gray-700">
                            Drop your Excel or CSV file here, or{" "}
                            <Button
                              variant="link"
                              onClick={() => fileInputRef.current?.click()}
                              disabled={isProcessing}
                              className="p-0 h-auto font-medium"
                            >
                              browse
                            </Button>
                          </p>
                          <p className="text-sm text-gray-500 mt-2">Supports .xlsx, .xls, and .csv files (max 10MB)</p>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Configuration Forms */}
                {invoiceData && (
                  <div className="grid md:grid-cols-2 gap-8">
                    {/* Company Configuration */}
                    <Card className="bg-blue-50">
                      <CardHeader>
                        <CardTitle className="text-blue-800">Company Information</CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <div>
                          <Label htmlFor="senderIdentifier">Sender Identifier *</Label>
                          <Input
                            id="senderIdentifier"
                            type="text"
                            value={companyConfig.senderIdentifier}
                            onChange={(e) =>
                              setCompanyConfig((prev) => ({ ...prev, senderIdentifier: e.target.value }))
                            }
                            required
                          />
                        </div>
                        <div>
                          <Label htmlFor="companyName">Company Name *</Label>
                          <Input
                            id="companyName"
                            type="text"
                            value={companyConfig.companyName}
                            onChange={(e) => setCompanyConfig((prev) => ({ ...prev, companyName: e.target.value }))}
                            required
                          />
                        </div>
                        <div>
                          <Label htmlFor="companyAddress">Address</Label>
                          <Input
                            id="companyAddress"
                            type="text"
                            value={companyConfig.address}
                            onChange={(e) => setCompanyConfig((prev) => ({ ...prev, address: e.target.value }))}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <Label htmlFor="companyCity">City</Label>
                            <Input
                              id="companyCity"
                              type="text"
                              value={companyConfig.city}
                              onChange={(e) => setCompanyConfig((prev) => ({ ...prev, city: e.target.value }))}
                            />
                          </div>
                          <div>
                            <Label htmlFor="companyPostalCode">Postal Code</Label>
                            <Input
                              id="companyPostalCode"
                              type="text"
                              value={companyConfig.postalCode}
                              onChange={(e) => setCompanyConfig((prev) => ({ ...prev, postalCode: e.target.value }))}
                            />
                          </div>
                        </div>
                      </CardContent>
                    </Card>

                    {/* Client Configuration */}
                    <Card className="bg-green-50">
                      <CardHeader>
                        <CardTitle className="text-green-800">Client Information</CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <div>
                          <Label htmlFor="clientIdentifier">Client Identifier</Label>
                          <Input
                            id="clientIdentifier"
                            type="text"
                            value={clientConfig.identifier}
                            onChange={(e) => setClientConfig((prev) => ({ ...prev, identifier: e.target.value }))}
                          />
                        </div>
                        <div>
                          <Label htmlFor="clientName">Client Name</Label>
                          <Input
                            id="clientName"
                            type="text"
                            value={clientConfig.name}
                            onChange={(e) => setClientConfig((prev) => ({ ...prev, name: e.target.value }))}
                          />
                        </div>
                        <div>
                          <Label htmlFor="clientAddress">Address</Label>
                          <Input
                            id="clientAddress"
                            type="text"
                            value={clientConfig.address}
                            onChange={(e) => setClientConfig((prev) => ({ ...prev, address: e.target.value }))}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <Label htmlFor="clientCity">City</Label>
                            <Input
                              id="clientCity"
                              type="text"
                              value={clientConfig.city}
                              onChange={(e) => setClientConfig((prev) => ({ ...prev, city: e.target.value }))}
                            />
                          </div>
                          <div>
                            <Label htmlFor="clientPostalCode">Postal Code</Label>
                            <Input
                              id="clientPostalCode"
                              type="text"
                              value={clientConfig.postalCode}
                              onChange={(e) => setClientConfig((prev) => ({ ...prev, postalCode: e.target.value }))}
                            />
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </div>
                )}

                {/* Invoice Configuration */}
                {invoiceData && (
                  <Card className="bg-purple-50">
                    <CardHeader>
                      <CardTitle className="text-purple-800">Invoice Details</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div>
                          <Label htmlFor="invoiceNumber">Invoice Number *</Label>
                          <Input
                            id="invoiceNumber"
                            type="text"
                            value={invoiceConfig.invoiceNumber}
                            onChange={(e) => setInvoiceConfig((prev) => ({ ...prev, invoiceNumber: e.target.value }))}
                            required
                          />
                        </div>
                        <div>
                          <Label htmlFor="invoiceDate">Invoice Date</Label>
                          <Input
                            id="invoiceDate"
                            type="date"
                            value={invoiceConfig.invoiceDate}
                            onChange={(e) => setInvoiceConfig((prev) => ({ ...prev, invoiceDate: e.target.value }))}
                          />
                        </div>
                        <div>
                          <Label htmlFor="dueDate">Due Date</Label>
                          <Input
                            id="dueDate"
                            type="date"
                            value={invoiceConfig.dueDate}
                            onChange={(e) => setInvoiceConfig((prev) => ({ ...prev, dueDate: e.target.value }))}
                          />
                        </div>
                        <div>
                          <Label htmlFor="currency">Currency</Label>
                          <Select
                            value={invoiceConfig.currency}
                            onValueChange={(value) => setInvoiceConfig((prev) => ({ ...prev, currency: value }))}
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="TND">TND - Tunisian Dinar</SelectItem>
                              <SelectItem value="EUR">EUR - Euro</SelectItem>
                              <SelectItem value="USD">USD - US Dollar</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )}

                {/* Data Preview */}
                {invoiceData && (
                  <Card>
                    <CardHeader>
                      <CardTitle>Extracted Data Preview</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="grid md:grid-cols-2 gap-6">
                        <div>
                          <div className="flex items-center gap-2 mb-2">
                            <h4 className="font-medium text-gray-700">Invoice Items</h4>
                            <Badge variant="secondary">{invoiceData.items.length}</Badge>
                          </div>
                          <div className="max-h-40 overflow-y-auto bg-white rounded border">
                            <table className="w-full text-sm">
                              <thead className="bg-gray-100 sticky top-0">
                                <tr>
                                  <th className="px-3 py-2 text-left">Description</th>
                                  <th className="px-3 py-2 text-right">Qty</th>
                                  <th className="px-3 py-2 text-right">Price</th>
                                  <th className="px-3 py-2 text-right">Total</th>
                                </tr>
                              </thead>
                              <tbody>
                                {invoiceData.items.slice(0, 10).map((item, index) => (
                                  <tr key={index} className="border-t">
                                    <td className="px-3 py-2">{item.description}</td>
                                    <td className="px-3 py-2 text-right">{item.quantity}</td>
                                    <td className="px-3 py-2 text-right">{item.unitPrice}</td>
                                    <td className="px-3 py-2 text-right">{item.totalAmount}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                        <div>
                          <h4 className="font-medium text-gray-700 mb-2">Totals</h4>
                          <Card>
                            <CardContent className="p-4 space-y-2">
                              {Object.entries(invoiceData.totals).map(([key, value]) => (
                                <div key={key} className="flex justify-between text-sm">
                                  <span className="capitalize">{key.replace(/([A-Z])/g, " $1")}</span>
                                  <span className="font-medium">{value}</span>
                                </div>
                              ))}
                            </CardContent>
                          </Card>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )}

                {/* Generate XML Button */}
                {invoiceData && (
                  <div className="flex justify-center">
                    <Button
                      onClick={generateXML}
                      disabled={isProcessing}
                      size="lg"
                      className="bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700"
                    >
                      {isProcessing ? "Generating..." : "Generate TEIF XML"}
                    </Button>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="sign" className="space-y-8">
                {/* XML Input Section */}
                <Card>
                  <CardHeader>
                    <CardTitle>XML Document to Sign</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {!generatedXML ? (
                      <div className="border-2 border-dashed border-gray-300 rounded-lg p-8 text-center">
                        <input
                          ref={xmlFileInputRef}
                          type="file"
                          accept=".xml"
                          onChange={handleXMLFileUpload}
                          className="hidden"
                        />
                        <div className="space-y-4">
                          <div className="text-4xl text-gray-400">📄</div>
                          <div>
                            <p className="text-lg font-medium text-gray-700">
                              No XML available. Either{" "}
                              <Button
                                variant="link"
                                onClick={() => setActiveTab("convert")}
                                className="p-0 h-auto font-medium"
                              >
                                generate from Excel/CSV
                              </Button>{" "}
                              or{" "}
                              <Button
                                variant="link"
                                onClick={() => xmlFileInputRef.current?.click()}
                                className="p-0 h-auto font-medium"
                              >
                                upload XML file
                              </Button>
                            </p>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className="flex justify-between items-center">
                          <Badge variant="outline" className="text-green-600 border-green-600">
                            ✓ XML Ready for Signing
                          </Badge>
                          <Button variant="outline" size="sm" onClick={() => xmlFileInputRef.current?.click()}>
                            Load Different XML
                          </Button>
                        </div>
                        <div className="max-h-40 overflow-y-auto bg-gray-50 rounded p-3 text-sm font-mono border">
                          {generatedXML.substring(0, 500)}...
                        </div>
                        <input
                          ref={xmlFileInputRef}
                          type="file"
                          accept=".xml"
                          onChange={handleXMLFileUpload}
                          className="hidden"
                        />
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* Signing Instructions */}
                <Card className="bg-yellow-50 border-yellow-200">
                  <CardHeader>
                    <CardTitle className="text-yellow-800">Before Signing</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ul className="text-sm text-yellow-700 space-y-1">
                      <li>• Ensure NexU or TunSign is running on port 9795</li>
                      <li>• Connect your smart card or USB token</li>
                      <li>• Verify your certificate is valid and not expired</li>
                    </ul>
                  </CardContent>
                </Card>

                {/* Sign Button */}
                {generatedXML && (
                  <div className="flex justify-center">
                    <Button
                      onClick={signXML}
                      disabled={isProcessing}
                      size="lg"
                      className="bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700"
                    >
                      {isProcessing ? "Signing..." : "Sign with Digital Certificate"}
                    </Button>
                  </div>
                )}

                {/* Signed XML Result */}
                {signedXML && (
                  <Card className="bg-green-50">
                    <CardHeader>
                      <div className="flex justify-between items-center">
                        <CardTitle className="text-green-800">✓ Digitally Signed XML</CardTitle>
                        <Button
                          onClick={() => downloadFile("teif_signed.xml", signedXML)}
                          className="bg-green-600 hover:bg-green-700"
                        >
                          Download Signed XML
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <div className="max-h-60 overflow-y-auto bg-white rounded border p-4 text-sm font-mono">
                        {signedXML}
                      </div>
                    </CardContent>
                  </Card>
                )}
              </TabsContent>
            </div>
          </Tabs>
        </Card>
      </div>
    </div>
  )
}

export default function ElFatooraApp() {
  return (
    <div>
      <script src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js"></script>
      <script src="https://cdnjs.cloudflare.com/ajax/libs/PapaParse/5.4.1/papaparse.min.js"></script>
      <ElFatooraAppContent />
    </div>
  )
}
