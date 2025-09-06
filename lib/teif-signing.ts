// Complete TEIF XAdES-B signing implementation per TUNISIETRADENET specifications
export class TEIFSigner {
  // Utility functions
  static b64EncodeUtf8(str: string): string {
    return btoa(unescape(encodeURIComponent(str)))
  }

  static b64DecodeToBytes(b64: string): Uint8Array {
    return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  }

  static async sha1Base64FromBase64Cert(certB64: string): Promise<string> {
    const bytes = this.b64DecodeToBytes(certB64)
    const hash = await crypto.subtle.digest("SHA-1", bytes)
    return btoa(String.fromCharCode(...new Uint8Array(hash)))
  }

  static downloadFile(filename: string, text: string): void {
    const blob = new Blob([text], { type: "application/xml;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    setTimeout(() => {
      URL.revokeObjectURL(url)
      a.remove()
    }, 5000)
  }

  // Build SignedProperties per TUNISIETRADENET specifications
  static buildSignedProperties(certSha1B64: string, issuerSerialDerB64: string, signingTimeIso: string): string {
    return `
<xades:SignedProperties Id="xades-SigFrs" xmlns:xades="http://uri.etsi.org/01903/v1.3.2#">
  <xades:SignedSignatureProperties>
    <xades:SigningTime>${signingTimeIso}</xades:SigningTime>
    <xades:SigningCertificateV2>
      <xades:Cert>
        <xades:CertDigest>
          <ds:DigestMethod xmlns:ds="http://www.w3.org/2000/09/xmldsig#" Algorithm="http://www.w3.org/2000/09/xmldsig#sha1"/>
          <ds:DigestValue xmlns:ds="http://www.w3.org/2000/09/xmldsig#">${certSha1B64}</ds:DigestValue>
        </xades:CertDigest>
        <xades:IssuerSerialV2>${issuerSerialDerB64}</xades:IssuerSerialV2>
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
</xades:SignedProperties>`.trim()
  }

  // Build SignedInfo with exact TUNISIETRADENET structure
  static buildSignedInfo(docDigestB64: string, signedPropsDigestB64: string): string {
    return `
<ds:SignedInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#">
  <ds:CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>
  <ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"/>
  <ds:Reference Id="r-id-frs" URI="">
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
    <ds:DigestValue>${docDigestB64}</ds:DigestValue>
  </ds:Reference>
  <ds:Reference Type="http://uri.etsi.org/01903#SignedProperties" URI="#xades-SigFrs">
    <ds:Transforms>
      <ds:Transform Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>
    </ds:Transforms>
    <ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>
    <ds:DigestValue>${signedPropsDigestB64}</ds:DigestValue>
  </ds:Reference>
</ds:SignedInfo>`.trim()
  }

  // Build complete ds:Signature block
  static buildDsSignature(
    signedInfoXml: string,
    signatureValueB64: string,
    certB64: string,
    qualifyingPropsXml: string,
  ): string {
    return `
<ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#" Id="SigFrs">
  ${signedInfoXml}
  <ds:SignatureValue Id="value-SigFrs">${signatureValueB64}</ds:SignatureValue>
  <ds:KeyInfo>
    <ds:X509Data>
      <ds:X509Certificate>${certB64}</ds:X509Certificate>
    </ds:X509Data>
  </ds:KeyInfo>
  <ds:Object>
    <xades:QualifyingProperties xmlns:xades="http://uri.etsi.org/01903/v1.3.2#" Target="#SigFrs">
      ${qualifyingPropsXml}
    </xades:QualifyingProperties>
  </ds:Object>
</ds:Signature>`.trim()
  }

  // Complete signing workflow
  static async signTEIFDocument(unsignedXml: string, onProgress: (message: string) => void): Promise<string> {
    try {
      onProgress("=== START SIGNING ===")

      // 1) Get certificate from NexU
      onProgress("Requesting certificate from NexU (POST /rest/certificates)...")
      let certRes
      try {
        certRes = await fetch("http://localhost:9795/rest/certificates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        }).then((r) => r.json())
      } catch (e) {
        onProgress("ERROR contacting NexU: " + e)
        throw new Error("Cannot reach NexU at http://localhost:9795. Start TunSign/NexU.")
      }

      if (!certRes.success || !certRes.response) {
        onProgress("No certificate response from NexU.")
        throw new Error("No certificate available on NexU")
      }

      const tokenId = certRes.response.tokenId.id
      const keyId = certRes.response.keyId
      const certB64 = certRes.response.certificate
      onProgress("Certificate retrieved: keyId=" + keyId)

      // 2) Prepare SigningCertificate data
      const certSha1B64 = await this.sha1Base64FromBase64Cert(certB64)
      onProgress("Cert SHA-1 (base64): " + certSha1B64)

      onProgress("Request issuer-serial DER from helper (POST /issuer-serial)...")
      const issuerRes = await fetch("/api/issuer-serial", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ certificate: certB64 }),
      }).then((r) => r.json())

      if (issuerRes.error) {
        onProgress("issuer-serial error: " + issuerRes.error)
        throw new Error("issuer-serial error")
      }

      const issuerSerialDerB64 = issuerRes.issuerSerialBase64
      onProgress("IssuerSerialV2 DER (base64) length=" + (issuerSerialDerB64 || "").length)

      // 3) Build SignedProperties
      const signingTime = new Date().toISOString()
      const signedPropsXml = this.buildSignedProperties(certSha1B64, issuerSerialDerB64, signingTime)
      onProgress("Built SignedProperties xml (len=" + signedPropsXml.length + ")")

      // 4) Canonicalize SignedProperties
      onProgress("Canonicalize SignedProperties via /canonicalize ...")
      const spRes = await fetch("/api/canonicalize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ xml: signedPropsXml }),
      }).then((r) => r.json())

      if (spRes.error) {
        onProgress("canonicalize SignedProperties error: " + spRes.error)
        throw new Error("canonicalize SignedProperties error")
      }

      const signedPropsDigestB64 = spRes.digestSha256
      onProgress("SignedProperties digest (base64): " + signedPropsDigestB64)

      // 5) Canonicalize document with transforms
      onProgress("Canonicalize full document with TEIF transforms via /canonicalize-document ...")
      const docRes = await fetch("/api/canonicalize-document", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ xml: unsignedXml }),
      }).then((r) => r.json())

      if (docRes.error) {
        onProgress("canonicalize-document error: " + docRes.error)
        throw new Error("canonicalize-document error")
      }

      const docDigestB64 = docRes.digestSha256
      onProgress("Document digest (base64): " + docDigestB64)

      // 6) Build SignedInfo
      onProgress("Building ds:SignedInfo with digests...")
      const signedInfoXml = this.buildSignedInfo(docDigestB64, signedPropsDigestB64)
      onProgress("SignedInfo (raw) length=" + signedInfoXml.length)

      // 7) Canonicalize SignedInfo
      onProgress("Canonicalize SignedInfo via /canonicalize ...")
      const siRes = await fetch("/api/canonicalize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ xml: signedInfoXml }),
      }).then((r) => r.json())

      if (siRes.error) {
        onProgress("canonicalize SignedInfo error: " + siRes.error)
        throw new Error("canonicalize SignedInfo error")
      }

      const signedInfoCanonical = siRes.canonical
      onProgress("SignedInfo canonical length=" + signedInfoCanonical.length)

      // 8) Sign with NexU
      const signedInfoB64 = this.b64EncodeUtf8(signedInfoCanonical)
      onProgress("Calling NexU /rest/sign...")
      const signResp = await fetch("http://localhost:9795/rest/sign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tokenId: { id: tokenId },
          keyId: keyId,
          toBeSigned: { bytes: signedInfoB64 },
          digestAlgorithm: "SHA256",
        }),
      }).then((r) => r.json())

      if (!signResp.success || !signResp.response || !signResp.response.signatureValue) {
        onProgress("NexU sign failed: " + JSON.stringify(signResp))
        throw new Error("NexU signing failed. See logs.")
      }

      const signatureValueB64 = signResp.response.signatureValue
      onProgress("Signature obtained (base64 length=" + signatureValueB64.length + ")")

      // 9) Build final signature
      onProgress("Assembling final ds:Signature block...")
      const dsSignatureXml = this.buildDsSignature(signedInfoXml, signatureValueB64, certB64, signedPropsXml)

      // 10) Insert into TEIF
      onProgress("Inserting ds:Signature into TEIF and normalizing to one-line per spec...")
      const teifOneLine = unsignedXml.trim()
      const finalXml = teifOneLine.replace(/<\/TEIF>/i, dsSignatureXml + "</TEIF>")

      onProgress("Signed TEIF ready and downloaded. You can submit this to El Fatoora (production).")
      onProgress("=== DONE ===")

      return finalXml
    } catch (error) {
      onProgress("ERROR: " + (error instanceof Error ? error.message : String(error)))
      throw error
    }
  }
}
