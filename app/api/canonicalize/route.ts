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

// Standard canonicalization for SignedProperties/SignedInfo
function exclusiveCanonicalize(xmlFragment: string): string {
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

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const xml = body.xml

    if (!xml) {
      return NextResponse.json({ error: "xml missing in body" }, { status: 400 })
    }

    console.log("=== STANDARD CANONICALIZE ===")
    console.log("Input length:", xml.length)

    const canonical = exclusiveCanonicalize(xml)
    const digestSha256 = sha256Base64FromStringUtf8(canonical)

    console.log("Result digest:", digestSha256)
    console.log("=============================")

    return NextResponse.json({ canonical, digestSha256 })
  } catch (err: any) {
    console.error("Canonicalize error:", err)
    return NextResponse.json(
      {
        error: err.message,
        stack: err.stack,
      },
      { status: 500 },
    )
  }
}
