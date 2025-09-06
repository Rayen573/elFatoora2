import { type NextRequest, NextResponse } from "next/server"
import forge from "node-forge"

// IssuerSerialV2 construction
function buildIssuerSerialV2(certBase64: string) {
  try {
    const certDer = forge.util.createBuffer(forge.util.decode64(certBase64), "raw")
    const asn1Cert = forge.asn1.fromDer(certDer)
    const cert = forge.pki.certificateFromAsn1(asn1Cert)

    const asn1 = forge.asn1

    function attrToAsn1(attr: any) {
      const oid = attr.type || attr.oid
      const value = attr.value

      const attrTypeOID = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OID, false, asn1.oidToDer(oid).getBytes())

      const valueNode = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.UTF8, false, forge.util.encodeUtf8(value))

      const atv = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [attrTypeOID, valueNode])

      return asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SET, true, [atv])
    }

    const rdnSequence = cert.issuer.attributes.map((attr: any) => attrToAsn1(attr))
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
      issuerName: cert.issuer.attributes.map((a: any) => `${a.shortName || a.name}=${a.value}`).join(", "),
      serialNumber: cert.serialNumber,
    }
  } catch (error) {
    console.error("IssuerSerialV2 construction error:", error)
    throw error
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const certificateB64 = body.certificate

    if (!certificateB64) {
      return NextResponse.json({ error: "certificate missing in body" }, { status: 400 })
    }

    const result = buildIssuerSerialV2(certificateB64)
    return NextResponse.json(result)
  } catch (err: any) {
    console.error("IssuerSerial error:", err)
    return NextResponse.json(
      {
        error: err.message,
        stack: err.stack,
      },
      { status: 500 },
    )
  }
}
