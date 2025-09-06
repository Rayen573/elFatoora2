export interface AppError {
  code: string
  message: string
  details?: string
  timestamp: Date
  context?: Record<string, any>
}

export class ElFatooraError extends Error {
  public code: string
  public details?: string
  public context?: Record<string, any>
  public timestamp: Date

  constructor(code: string, message: string, details?: string, context?: Record<string, any>) {
    super(message)
    this.name = "ElFatooraError"
    this.code = code
    this.details = details
    this.context = context
    this.timestamp = new Date()
  }
}

export const ERROR_CODES = {
  // File processing errors
  FILE_INVALID_FORMAT: "FILE_INVALID_FORMAT",
  FILE_CORRUPTED: "FILE_CORRUPTED",
  FILE_TOO_LARGE: "FILE_TOO_LARGE",
  FILE_EMPTY: "FILE_EMPTY",
  PARSER_NOT_LOADED: "PARSER_NOT_LOADED",

  // Data extraction errors
  DATA_EXTRACTION_FAILED: "DATA_EXTRACTION_FAILED",
  INVOICE_NUMBER_MISSING: "INVOICE_NUMBER_MISSING",
  CLIENT_INFO_MISSING: "CLIENT_INFO_MISSING",
  ITEMS_NOT_FOUND: "ITEMS_NOT_FOUND",

  // Validation errors
  VALIDATION_FAILED: "VALIDATION_FAILED",
  REQUIRED_FIELD_MISSING: "REQUIRED_FIELD_MISSING",
  INVALID_DATE_FORMAT: "INVALID_DATE_FORMAT",
  INVALID_AMOUNT_FORMAT: "INVALID_AMOUNT_FORMAT",

  // XML generation errors
  XML_GENERATION_FAILED: "XML_GENERATION_FAILED",
  XML_INVALID_STRUCTURE: "XML_INVALID_STRUCTURE",

  // Signing errors
  NEXU_CONNECTION_FAILED: "NEXU_CONNECTION_FAILED",
  CERTIFICATE_NOT_FOUND: "CERTIFICATE_NOT_FOUND",
  SIGNING_FAILED: "SIGNING_FAILED",
  CANONICALIZATION_FAILED: "CANONICALIZATION_FAILED",

  // Network errors
  NETWORK_ERROR: "NETWORK_ERROR",
  API_ERROR: "API_ERROR",
  TIMEOUT_ERROR: "TIMEOUT_ERROR",

  // System errors
  BROWSER_NOT_SUPPORTED: "BROWSER_NOT_SUPPORTED",
  CRYPTO_API_NOT_AVAILABLE: "CRYPTO_API_NOT_AVAILABLE",
  UNKNOWN_ERROR: "UNKNOWN_ERROR",
} as const

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES]

export function createError(
  code: ErrorCode,
  message: string,
  details?: string,
  context?: Record<string, any>,
): ElFatooraError {
  return new ElFatooraError(code, message, details, context)
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ElFatooraError) {
    return error.message
  }
  if (error instanceof Error) {
    return error.message
  }
  return String(error)
}

export function getErrorDetails(error: unknown): {
  code: string
  message: string
  details?: string
  context?: Record<string, any>
} {
  if (error instanceof ElFatooraError) {
    return {
      code: error.code,
      message: error.message,
      details: error.details,
      context: error.context,
    }
  }
  if (error instanceof Error) {
    return {
      code: ERROR_CODES.UNKNOWN_ERROR,
      message: error.message,
      details: error.stack,
    }
  }
  return {
    code: ERROR_CODES.UNKNOWN_ERROR,
    message: String(error),
  }
}

export function isNetworkError(error: unknown): boolean {
  if (error instanceof ElFatooraError) {
    return [
      ERROR_CODES.NETWORK_ERROR,
      ERROR_CODES.API_ERROR,
      ERROR_CODES.TIMEOUT_ERROR,
      ERROR_CODES.NEXU_CONNECTION_FAILED,
    ].includes(error.code as ErrorCode)
  }
  if (error instanceof Error) {
    return error.message.includes("fetch") || error.message.includes("network") || error.message.includes("connection")
  }
  return false
}

export function shouldRetry(error: unknown): boolean {
  if (error instanceof ElFatooraError) {
    return [ERROR_CODES.NETWORK_ERROR, ERROR_CODES.TIMEOUT_ERROR, ERROR_CODES.API_ERROR].includes(
      error.code as ErrorCode,
    )
  }
  return isNetworkError(error)
}

export function getRetryDelay(attempt: number): number {
  // Exponential backoff: 1s, 2s, 4s, 8s, 16s
  return Math.min(1000 * Math.pow(2, attempt), 16000)
}

export async function withRetry<T>(
  operation: () => Promise<T>,
  maxAttempts = 3,
  onRetry?: (attempt: number, error: unknown) => void,
): Promise<T> {
  let lastError: unknown

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await operation()
    } catch (error) {
      lastError = error

      if (attempt === maxAttempts - 1 || !shouldRetry(error)) {
        throw error
      }

      if (onRetry) {
        onRetry(attempt + 1, error)
      }

      const delay = getRetryDelay(attempt)
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }

  throw lastError
}

export function validateRequiredFields(data: Record<string, any>, requiredFields: string[]): void {
  const missingFields = requiredFields.filter((field) => !data[field] || String(data[field]).trim() === "")

  if (missingFields.length > 0) {
    throw createError(
      ERROR_CODES.REQUIRED_FIELD_MISSING,
      `Missing required fields: ${missingFields.join(", ")}`,
      `Please fill in all required fields before proceeding.`,
      { missingFields, providedFields: Object.keys(data) },
    )
  }
}

export function validateFileSize(file: File, maxSizeMB = 10): void {
  const maxSizeBytes = maxSizeMB * 1024 * 1024
  if (file.size > maxSizeBytes) {
    throw createError(
      ERROR_CODES.FILE_TOO_LARGE,
      `File size exceeds ${maxSizeMB}MB limit`,
      `Please choose a smaller file. Current size: ${(file.size / 1024 / 1024).toFixed(2)}MB`,
      { fileSize: file.size, maxSize: maxSizeBytes, fileName: file.name },
    )
  }
}

export function validateFileType(file: File, allowedTypes: string[]): void {
  const fileExtension = file.name.toLowerCase().split(".").pop()
  if (!fileExtension || !allowedTypes.includes(`.${fileExtension}`)) {
    throw createError(
      ERROR_CODES.FILE_INVALID_FORMAT,
      `Invalid file format: .${fileExtension}`,
      `Please upload a file with one of these formats: ${allowedTypes.join(", ")}`,
      { fileName: file.name, fileType: fileExtension, allowedTypes },
    )
  }
}

export function validateDateFormat(dateString: string, fieldName: string): void {
  if (!dateString) return

  const date = new Date(dateString)
  if (isNaN(date.getTime())) {
    throw createError(
      ERROR_CODES.INVALID_DATE_FORMAT,
      `Invalid date format for ${fieldName}`,
      `Please enter a valid date in YYYY-MM-DD format.`,
      { fieldName, providedValue: dateString },
    )
  }
}

export function checkBrowserSupport(): void {
  // Check for required APIs
  if (!window.crypto || !window.crypto.subtle) {
    throw createError(
      ERROR_CODES.CRYPTO_API_NOT_AVAILABLE,
      "Browser does not support required cryptographic APIs",
      "Please use a modern browser that supports Web Crypto API (Chrome 37+, Firefox 34+, Safari 7+, Edge 12+).",
    )
  }

  if (!window.fetch) {
    throw createError(
      ERROR_CODES.BROWSER_NOT_SUPPORTED,
      "Browser does not support required APIs",
      "Please use a modern browser that supports the Fetch API.",
    )
  }
}

export function logError(error: unknown, context?: Record<string, any>): void {
  const errorDetails = getErrorDetails(error)
  console.error("ElFatoora Error:", {
    ...errorDetails,
    context,
    timestamp: new Date().toISOString(),
  })
}
