export interface SigningConfig {
  certificateId: string
  pin: string
  xmlContent: string
}

export interface SigningResult {
  success: boolean
  signedXml?: string
  error?: string
}

// NexU/TunSign integration utilities
export class NexUSigningService {
  private static readonly NEXU_URL = "http://localhost:9795"

  static async checkNexUAvailability(): Promise<boolean> {
    try {
      const response = await fetch(`${this.NEXU_URL}/rest/certificates`, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
        },
      })
      return response.ok
    } catch (error) {
      console.error("NexU not available:", error)
      return false
    }
  }

  static async getCertificates(): Promise<any[]> {
    try {
      const response = await fetch(`${this.NEXU_URL}/rest/certificates`, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
        },
      })

      if (!response.ok) {
        throw new Error("Failed to fetch certificates")
      }

      return await response.json()
    } catch (error) {
      console.error("Error fetching certificates:", error)
      throw error
    }
  }

  static async signDocument(config: SigningConfig): Promise<SigningResult> {
    try {
      // Step 1: Canonicalize the document
      const canonicalizeResponse = await fetch("/api/canonicalize-document", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          xmlContent: config.xmlContent,
          xpath: "//ds:SignedInfo",
        }),
      })

      if (!canonicalizeResponse.ok) {
        throw new Error("Failed to canonicalize document")
      }

      const { canonicalizedXml } = await canonicalizeResponse.json()

      // Step 2: Get certificate info
      const certificates = await this.getCertificates()
      const selectedCert = certificates.find((cert) => cert.id === config.certificateId)

      if (!selectedCert) {
        throw new Error("Certificate not found")
      }

      // Step 3: Create signature request
      const signatureRequest = {
        toBeSigned: {
          bytes: btoa(canonicalizedXml),
        },
        digestAlgorithm: "SHA256",
        tokenId: {
          id: config.certificateId,
        },
        keyId: selectedCert.keyId,
        signatureAlgorithm: "RSA_SHA256",
      }

      // Step 4: Sign with NexU
      const signResponse = await fetch(`${this.NEXU_URL}/rest/sign`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(signatureRequest),
      })

      if (!signResponse.ok) {
        throw new Error("Signing failed")
      }

      const signResult = await signResponse.json()

      // Step 5: Build final signed XML
      const signedXml = await this.buildSignedXml(config.xmlContent, signResult.signatureValue, selectedCert)

      return {
        success: true,
        signedXml,
      }
    } catch (error) {
      console.error("Signing error:", error)
      return {
        success: false,
        error: error instanceof Error ? error.message : "Unknown signing error",
      }
    }
  }

  private static async buildSignedXml(originalXml: string, signatureValue: string, certificate: any): Promise<string> {
    // Get certificate info for IssuerSerialV2
    const issuerResponse = await fetch("/api/issuer-serial", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        certificate: certificate.certificate,
      }),
    })

    const { issuerSerialV2 } = await issuerResponse.json()

    // Build the complete signed XML with XAdES-B signature
    const signedInfo = `
      <ds:SignedInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#">
        <ds:CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>
        <ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"/>
        <ds:Reference URI="">
          <ds:Transforms>
            <ds:Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"/>
            <ds:Transform Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>
          </ds:Transforms>
          <ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>
          <ds:DigestValue></ds:DigestValue>
        </ds:Reference>
      </ds:SignedInfo>`

    const keyInfo = `
      <ds:KeyInfo>
        <ds:X509Data>
          <ds:X509IssuerSerial>
            <ds:X509IssuerName>${issuerSerialV2.issuerName}</ds:X509IssuerName>
            <ds:X509SerialNumber>${issuerSerialV2.serialNumber}</ds:X509SerialNumber>
          </ds:X509IssuerSerial>
          <ds:X509Certificate>${certificate.certificate}</ds:X509Certificate>
        </ds:X509Data>
      </ds:KeyInfo>`

    const signature = `
      <ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#">
        ${signedInfo}
        <ds:SignatureValue>${signatureValue}</ds:SignatureValue>
        ${keyInfo}
      </ds:Signature>`

    // Insert signature into the original XML
    const parser = new DOMParser()
    const xmlDoc = parser.parseFromString(originalXml, "text/xml")
    const root = xmlDoc.documentElement

    const signatureElement = parser.parseFromString(signature, "text/xml").documentElement
    root.appendChild(signatureElement)

    return new XMLSerializer().serializeToString(xmlDoc)
  }
}

// Utility functions for XML processing
export function downloadSignedXml(signedXml: string, filename = "signed-document.xml") {
  const blob = new Blob([signedXml], { type: "application/xml" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export function validateXmlStructure(xmlContent: string): boolean {
  try {
    const parser = new DOMParser()
    const xmlDoc = parser.parseFromString(xmlContent, "text/xml")
    const parseError = xmlDoc.getElementsByTagName("parsererror")
    return parseError.length === 0
  } catch (error) {
    return false
  }
}
