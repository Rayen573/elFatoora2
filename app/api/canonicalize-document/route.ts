import { type NextRequest, NextResponse } from "next/server"
import { DOMParser } from "@xmldom/xmldom"
import { ExclusiveCanonicalization } from "xml-crypto"
import crypto from "crypto"

// SHA-256 digest calculation
function sha256Base64FromStringUtf8(s: string): string {
  const h = crypto.createHash("sha256")
  h.update(Buffer.from(s, "utf8"))
  const digest = h.digest("base64")
  return digest
}

// CRITICAL FIX: Proper XPath node-set filtering for document canonicalization
function applyXPathTransforms(doc: Document): Document {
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
function canonicalizeDocumentWithTransforms(xmlDocument: string): string {
  try {
    console.log("=== DOCUMENT CANONICALIZATION WITH XPATH TRANSFORMS ===")
    console.log("Input length:", xmlDocument.length)

    // Normalize line endings and remove BOM
    const normalizedXml = xmlDocument.replace(/^\uFEFF/, "").replace(/\r\n|\r/g, "\n")

    const doc = new DOMParser().parseFromString(normalizedXml, "text/xml")

    // Check for parser errors
    const parserError = doc.getElementsByTagName("parsererror")
    if (parserError.length > 0) {
      const errorMsg = parserError[0].textContent || parserError[0].textContent
      throw new Error("XML parsing failed: " + errorMsg)
    }

    // Apply the exact XPath transforms from TUNISIETRADENET specification:
    // 1. not(ancestor-or-self::ds:Signature)
    // 2. not(ancestor-or-self::RefTtnVal)
    // 3. Exclusive canonicalization

    const c14n = new ExclusiveCanonicalization()
    const rootElement = doc.documentElement

    // Custom traversal to filter out nodes with forbidden ancestors per TUNISIETRADENET spec
    function shouldIncludeNode(node: any): boolean {
      let current = node
      while (current) {
        if (current.nodeType !== 1) {
          // not element
          current = current.parentNode
          continue
        }

        const ns = current.namespaceURI
        const localName = current.localName

        // XPath: not(ancestor-or-self::ds:Signature)
        if (ns === "http://www.w3.org/2000/09/xmldsig#" && localName === "Signature") {
          return false
        }

        // XPath: not(ancestor-or-self::RefTtnVal)
        if (localName === "RefTtnVal") {
          return false
        }

        current = current.parentNode
      }
      return true
    }

    // Build filtered document for canonicalization per TUNISIETRADENET transforms
    const filteredDoc = doc.implementation.createDocument("", "", null)
    filteredDoc.appendChild(filteredDoc.importNode(rootElement, false)) // shallow copy

    function copyChildren(srcParent: any, destParent: any) {
      if (!srcParent || !srcParent.childNodes) {
        return
      }

      // Convert NodeList to array to ensure proper iteration
      const childNodes = Array.from(srcParent.childNodes)

      for (let i = 0; i < childNodes.length; i++) {
        const child = childNodes[i]
        if (child.nodeType === 1) {
          // Element node
          if (shouldIncludeNode(child)) {
            const newChild = filteredDoc.importNode(child, false) // shallow
            destParent.appendChild(newChild)
            copyChildren(child, newChild)
          }
        } else if (child.nodeType === 3 || child.nodeType === 4 || child.nodeType === 8) {
          // Text, CDATA, Comment — include if parent is allowed
          if (child.parentNode && shouldIncludeNode(child.parentNode)) {
            destParent.appendChild(filteredDoc.importNode(child, true))
          }
        }
      }
    }

    copyChildren(rootElement, filteredDoc.documentElement)

    // Apply exclusive canonicalization (3rd transform)
    const canonicalized = c14n.process(filteredDoc.documentElement)

    console.log("TUNISIETRADENET canonicalized XML:", canonicalized.length, "chars")
    console.log("First 200:", canonicalized.substring(0, 200))
    console.log("Last 200:", canonicalized.substring(canonicalized.length - 200))

    return canonicalized
  } catch (error) {
    console.error("TUNISIETRADENET document canonicalization error:", error)
    throw error
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const xml = body.xml

    if (!xml) {
      return NextResponse.json({ error: "xml missing in body" }, { status: 400 })
    }

    console.log("=== DOCUMENT CANONICALIZATION ===")
    console.log("Expected digest: sU7pmxCukGJAsOHpAqrKdPhjJZ4ZdejlOnmU8f3TjOs=")

    // Try primary approach
    let canonical: string, digestSha256: string
    try {
      canonical = canonicalizeDocumentWithTransforms(xml)
      digestSha256 = sha256Base64FromStringUtf8(canonical)
      console.log("Primary approach digest:", digestSha256)

      // Check if it matches expected
      if (digestSha256 === "sU7pmxCukGJAsOHpAqrKdPhjJZ4ZdejlOnmU8f3TjOs=") {
        console.log("✓ PRIMARY APPROACH SUCCESS!")
      } else {
        console.log("✗ Primary approach failed")
      }
    } catch (error) {
      console.error("Primary canonicalization failed:", error)
      throw error
    }

    console.log("==================================")

    return NextResponse.json({ canonical, digestSha256 })
  } catch (err: any) {
    console.error("Document canonicalize error:", err)
    return NextResponse.json(
      {
        error: err.message,
        stack: err.stack,
      },
      { status: 500 },
    )
  }
}
