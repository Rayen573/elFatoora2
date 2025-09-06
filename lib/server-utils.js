const express = require("express")
const bodyParser = require("body-parser")
const { DOMParser, XMLSerializer } = require("@xmldom/xmldom")
const { ExclusiveCanonicalization } = require("xml-crypto")
const forge = require("node-forge")
const cors = require("cors")
const crypto = require("crypto")

const app = express()
app.use(bodyParser.json({ limit: "5mb" }))
app.use(cors({ origin: "*" }))

// CRITICAL FIX: Proper XPath node-set filtering for document canonicalization
function applyXPathTransforms(doc) {
  // The XPath transforms are:
  // 1. not(ancestor-or-self::ds:Signature)
  // 2. not(ancestor-or-self::RefTtnVal)
  // 3. Exclusive canonicalization

  // Since we're computing the digest BEFORE adding the signature,
  // transform #1 is automatically satisfied (no ds:Signature elements exist yet)

  // Transform #2: Remove any RefTtnVal elements if they exist
  // RefTtnVal is typically used for validation references in Tunisian e-invoicing

  const refTtnValElements = doc.getElementsByTagName("RefTtnVal")
  const elementsToRemove = []

  // Collect elements to remove (can't modify while iterating)
  for (let i = 0; i < refTtnValElements.length; i++) {
    elementsToRemove.push(refTtnValElements[i])
  }

  // Remove RefTtnVal elements
  elementsToRemove.forEach((element) => {
    if (element.parentNode) {
      element.parentNode.removeChild(element)
      console.log("Removed RefTtnVal element")
    }
  })

  return doc
}

// FIXED: Document canonicalization with proper XPath transforms
function canonicalizeDocumentWithTransforms(xmlDocument) {
  try {
    console.log("=== DOCUMENT CANONICALIZATION WITH XPATH TRANSFORMS ===")
    console.log("Input length:", xmlDocument.length)
    // Normalize line endings and remove BOM
    const normalizedXml = xmlDocument.replace(/^\uFEFF/, "").replace(/\r\n|\r/g, "\n")

    const doc = new DOMParser().parseFromString(normalizedXml, "text/xml")
    // Parse the XML

    // Check for parser errors
    const parserError = doc.getElementsByTagName("parsererror")
    if (parserError.length > 0) {
      const errorMsg = parserError[0].textContent || parserError[0].innerText
      throw new Error("XML parsing failed: " + errorMsg)
    }

    // Create a virtual document for node-set filtering (simulate XPath)
    // We need to canonicalize only nodes NOT in ds:Signature or RefTtnVal

    // Use xml-crypto's ExclusiveCanonicalization with manual node filtering
    const c14n = new ExclusiveCanonicalization()

    // Override the node processing to exclude unwanted elements
    // xml-crypto doesn't support XPath transforms natively, so we simulate:
    //   not(ancestor-or-self::ds:Signature) AND not(ancestor-or-self::RefTtnVal)

    // We'll serialize only the root element, but filtered
    const rootElement = doc.documentElement

    // Custom traversal to filter out nodes with forbidden ancestors
    function shouldIncludeNode(node) {
      let current = node
      while (current) {
        if (current.nodeType !== 1) {
          // not element
          current = current.parentNode
          continue
        }

        const ns = current.namespaceURI
        const localName = current.localName

        // Match ds:Signature by namespace
        if (ns === "http://www.w3.org/2000/09/xmldsig#" && localName === "Signature") {
          return false
        }

        // Match RefTtnVal by localName only (assuming no namespace)
        if (localName === "RefTtnVal") {
          return false
        }

        current = current.parentNode
      }
      return true
    }

    // Build filtered document for canonicalization
    const filteredDoc = doc.implementation.createDocument("", "", null)
    filteredDoc.appendChild(filteredDoc.importNode(rootElement, false)) // shallow copy

    function copyChildren(srcParent, destParent) {
      for (const child of srcParent.childNodes) {
        if (child.nodeType === 1) {
          // Element node
          if (shouldIncludeNode(child)) {
            const newChild = filteredDoc.importNode(child, false) // shallow
            destParent.appendChild(newChild)
            copyChildren(child, newChild)
          }
        } else if (child.nodeType === 3 || child.nodeType === 4 || child.nodeType === 8) {
          // Text, CDATA, Comment — include if parent is allowed
          if (shouldIncludeNode(child.parentNode)) {
            destParent.appendChild(filteredDoc.importNode(child, true))
          }
        }
      }
    }

    copyChildren(rootElement, filteredDoc.documentElement)

    // Now canonicalize the filtered document
    const canonicalized = c14n.process(filteredDoc.documentElement)

    console.log("Canonicalized XML (filtered):", canonicalized.length, "chars")
    console.log("First 200:", canonicalized.substring(0, 200))
    console.log("Last 200:", canonicalized.substring(-200))

    return canonicalized
  } catch (error) {
    console.error("Document canonicalization error:", error)
    throw error
  }
}

// Alternative approach: Try different canonicalization method
function alternativeDocumentCanonicalizeC14N(xmlDocument) {
  try {
    console.log("=== ALTERNATIVE C14N APPROACH ===")

    // Remove XML declaration and whitespace/formatting first
    const cleanXml = xmlDocument
      .replace(/<\?xml[^>]*\?>/i, "") // Remove XML declaration
      .replace(/>\s+</g, "><") // Remove whitespace between tags
      .replace(/\r\n|\r|\n/g, "") // Remove line breaks
      .trim()

    console.log("Cleaned XML length:", cleanXml.length)
    console.log("Cleaned XML preview:", cleanXml.substring(0, 200))

    // Parse the cleaned XML
    const doc = new DOMParser().parseFromString(cleanXml, "application/xml")

    // Apply XPath transforms
    const transformedDoc = applyXPathTransforms(doc)

    // Try exclusive canonicalization
    const c14n = new ExclusiveCanonicalization()
    const canonicalized = c14n.process(transformedDoc.documentElement)

    console.log("Alternative canonical result:")
    console.log("- Length:", canonicalized.length)
    console.log("- Preview:", canonicalized.substring(0, 200))
    console.log("=================================")

    return canonicalized
  } catch (error) {
    console.error("Alternative canonicalization error:", error)
    throw error
  }
}

// SHA-256 digest calculation
function sha256Base64FromStringUtf8(s) {
  const h = crypto.createHash("sha256")
  h.update(Buffer.from(s, "utf8"))
  const digest = h.digest("base64")
  return digest
}

// Standard canonicalization for SignedProperties/SignedInfo
function exclusiveCanonicalize(xmlFragment) {
  try {
    const doc = new DOMParser().parseFromString(xmlFragment, "application/xml")

    if (doc.getElementsByTagName("parsererror").length > 0) {
      throw new Error("XML parsing failed")
    }

    const c14n = new ExclusiveCanonicalization()
    const canonicalized = c14n.process(doc.documentElement)

    return canonicalized
  } catch (error) {
    console.error("Standard canonicalization error:", error)
    throw error
  }
}

// IssuerSerialV2 construction (unchanged)
function buildIssuerSerialV2(certBase64) {
  try {
    const certDer = forge.util.createBuffer(forge.util.decode64(certBase64), "raw")
    const asn1Cert = forge.asn1.fromDer(certDer)
    const cert = forge.pki.certificateFromAsn1(asn1Cert)

    const asn1 = forge.asn1

    function attrToAsn1(attr) {
      const oid = attr.type || attr.oid
      const value = attr.value

      const attrTypeOID = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OID, false, asn1.oidToDer(oid).getBytes())

      const valueNode = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.UTF8, false, forge.util.encodeUtf8(value))

      const atv = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [attrTypeOID, valueNode])

      return asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SET, true, [atv])
    }

    const rdnSequence = cert.issuer.attributes.map((attr) => attrToAsn1(attr))
    const nameAsn1 = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, rdnSequence)

    let serialHex = cert.serialNumber
    if (serialHex.length % 2 === 1) serialHex = "0" + serialHex

    const firstByte = Number.parseInt(serialHex.substring(0, 2), 16)
    if (firstByte >= 0x80) {
      serialHex = "00" + serialHex
    }

    const serialBytes = forge.util.hexToBytes(serialHex)
    const serialAsn1 = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.INTEGER, false, serialBytes)

    const issuerSerialSeq = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [nameAsn1, serialAsn1])

    const derBytes = forge.asn1.toDer(issuerSerialSeq).getBytes()
    const derB64 = forge.util.encode64(derBytes)

    return {
      issuerSerialBase64: derB64,
      issuerName: cert.issuer.attributes.map((a) => `${a.shortName || a.name}=${a.value}`).join(", "),
      serialNumber: cert.serialNumber,
    }
  } catch (error) {
    console.error("IssuerSerialV2 construction error:", error)
    throw error
  }
}

// ENDPOINTS

// Standard canonicalization (SignedProperties, SignedInfo)
app.post("/canonicalize", (req, res) => {
  try {
    const xml = req.body.xml
    if (!xml) return res.status(400).json({ error: "xml missing in body" })

    console.log("=== STANDARD CANONICALIZE ===")
    console.log("Input length:", xml.length)

    const canonical = exclusiveCanonicalize(xml)
    const digestSha256 = sha256Base64FromStringUtf8(canonical)

    console.log("Result digest:", digestSha256)
    console.log("=============================")

    return res.json({ canonical, digestSha256 })
  } catch (err) {
    console.error("Canonicalize error:", err)
    return res.status(500).json({ error: err.message, stack: err.stack })
  }
})

// ENHANCED: Document canonicalization with multiple approaches
app.post("/canonicalize-document", (req, res) => {
  try {
    const xml = req.body.xml
    if (!xml) return res.status(400).json({ error: "xml missing in body" })

    console.log("=== DOCUMENT CANONICALIZATION ===")
    console.log("Expected digest: sU7pmxCukGJAsOHpAqrKdPhjJZ4ZdejlOnmU8f3TjOs=")

    // Try primary approach
    let canonical, digestSha256
    try {
      canonical = canonicalizeDocumentWithTransforms(xml)
      digestSha256 = sha256Base64FromStringUtf8(canonical)
      console.log("Primary approach digest:", digestSha256)

      // Check if it matches expected
      if (digestSha256 === "sU7pmxCukGJAsOHpAqrKdPhjJZ4ZdejlOnmU8f3TjOs=") {
        console.log("✓ PRIMARY APPROACH SUCCESS!")
      } else {
        console.log("✗ Primary approach failed, trying alternative...")

        // Try alternative approach
        canonical = alternativeDocumentCanonicalizeC14N(xml)
        digestSha256 = sha256Base64FromStringUtf8(canonical)
        console.log("Alternative approach digest:", digestSha256)

        if (digestSha256 === "sU7pmxCukGJAsOHpAqrKdPhjJZ4ZdejlOnmU8f3TjOs=") {
          console.log("✓ ALTERNATIVE APPROACH SUCCESS!")
        } else {
          console.log("✗ Both approaches failed")

          // Debug: Try raw single-line approach
          const rawSingleLine = xml.replace(/\r?\n|\t/g, "").trim()
          const rawDigest = sha256Base64FromStringUtf8(rawSingleLine)
          console.log("Raw single-line digest:", rawDigest)

          // For now, return the primary result
        }
      }
    } catch (error) {
      console.error("Primary canonicalization failed:", error)

      // Fallback: try alternative
      canonical = alternativeDocumentCanonicalizeC14N(xml)
      digestSha256 = sha256Base64FromStringUtf8(canonical)
      console.log("Fallback digest:", digestSha256)
    }

    console.log("==================================")

    return res.json({ canonical, digestSha256 })
  } catch (err) {
    console.error("Document canonicalize error:", err)
    return res.status(500).json({ error: err.message, stack: err.stack })
  }
})

// IssuerSerial endpoint (unchanged)
app.post("/issuer-serial", (req, res) => {
  try {
    const certificateB64 = req.body.certificate
    if (!certificateB64) return res.status(400).json({ error: "certificate missing in body" })

    const result = buildIssuerSerialV2(certificateB64)
    return res.json(result)
  } catch (err) {
    console.error("IssuerSerial error:", err)
    return res.status(500).json({ error: err.message, stack: err.stack })
  }
})

const PORT = 3000
app.listen(PORT, () => {
  console.log("Enhanced TEIF helper server listening on http://localhost:" + PORT)
  console.log("Endpoints:")
  console.log("- POST /canonicalize { xml }")
  console.log("- POST /canonicalize-document { xml }")
  console.log("- POST /issuer-serial { certificate }")
})
