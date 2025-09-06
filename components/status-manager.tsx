"use client"

import React from "react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Progress } from "@/components/ui/progress"
import { CheckCircle, AlertCircle, Info, Loader2, X } from "lucide-react"
import { Button } from "@/components/ui/button"

export interface StatusMessage {
  id: string
  type: "success" | "error" | "info" | "warning" | "loading"
  title?: string
  message: string
  details?: string
  progress?: number
  persistent?: boolean
  timestamp: Date
  actions?: Array<{
    label: string
    action: () => void
    variant?: "default" | "outline" | "destructive"
  }>
}

interface StatusManagerProps {
  messages: StatusMessage[]
  onDismiss: (id: string) => void
  maxMessages?: number
  autoHideDelay?: number
}

export function StatusManager({ messages, onDismiss, maxMessages = 3, autoHideDelay = 5000 }: StatusManagerProps) {
  const visibleMessages = messages.slice(-maxMessages)

  React.useEffect(() => {
    const timers: NodeJS.Timeout[] = []

    messages.forEach((message) => {
      if (!message.persistent && message.type !== "loading" && autoHideDelay > 0) {
        const timer = setTimeout(() => {
          onDismiss(message.id)
        }, autoHideDelay)
        timers.push(timer)
      }
    })

    return () => {
      timers.forEach((timer) => clearTimeout(timer))
    }
  }, [messages, onDismiss, autoHideDelay])

  if (visibleMessages.length === 0) return null

  return (
    <div className="fixed top-4 right-4 z-50 space-y-2 max-w-md">
      {visibleMessages.map((message) => (
        <StatusAlert key={message.id} message={message} onDismiss={() => onDismiss(message.id)} />
      ))}
    </div>
  )
}

function StatusAlert({ message, onDismiss }: { message: StatusMessage; onDismiss: () => void }) {
  const getIcon = () => {
    switch (message.type) {
      case "success":
        return <CheckCircle className="h-4 w-4" />
      case "error":
        return <AlertCircle className="h-4 w-4" />
      case "warning":
        return <AlertCircle className="h-4 w-4" />
      case "loading":
        return <Loader2 className="h-4 w-4 animate-spin" />
      default:
        return <Info className="h-4 w-4" />
    }
  }

  const getAlertClassName = () => {
    switch (message.type) {
      case "success":
        return "border-green-500 bg-green-50"
      case "error":
        return "border-red-500 bg-red-50"
      case "warning":
        return "border-yellow-500 bg-yellow-50"
      case "loading":
        return "border-blue-500 bg-blue-50"
      default:
        return "border-blue-500 bg-blue-50"
    }
  }

  return (
    <Alert className={`${getAlertClassName()} shadow-lg animate-in slide-in-from-right-full duration-300`}>
      <div className="flex items-start justify-between">
        <div className="flex items-start space-x-2 flex-1">
          {getIcon()}
          <div className="flex-1 min-w-0">
            {message.title && <div className="font-semibold text-sm mb-1">{message.title}</div>}
            <AlertDescription className="text-sm">{message.message}</AlertDescription>
            {message.details && (
              <details className="mt-2">
                <summary className="cursor-pointer text-xs text-gray-600 hover:text-gray-800">Show details</summary>
                <div className="mt-1 text-xs text-gray-600 bg-white/50 p-2 rounded border">{message.details}</div>
              </details>
            )}
            {message.progress !== undefined && (
              <div className="mt-2">
                <Progress value={message.progress} className="h-2" />
                <div className="text-xs text-gray-600 mt-1">{message.progress}% complete</div>
              </div>
            )}
            {message.actions && message.actions.length > 0 && (
              <div className="flex gap-2 mt-3">
                {message.actions.map((action, index) => (
                  <Button
                    key={index}
                    size="sm"
                    variant={action.variant || "outline"}
                    onClick={action.action}
                    className="text-xs"
                  >
                    {action.label}
                  </Button>
                ))}
              </div>
            )}
          </div>
        </div>
        {!message.persistent && (
          <Button variant="ghost" size="sm" onClick={onDismiss} className="h-6 w-6 p-0 hover:bg-white/50">
            <X className="h-3 w-3" />
          </Button>
        )}
      </div>
    </Alert>
  )
}

export function useStatusManager() {
  const [messages, setMessages] = React.useState<StatusMessage[]>([])

  const addMessage = React.useCallback(
    (
      type: StatusMessage["type"],
      message: string,
      options?: Partial<Omit<StatusMessage, "id" | "type" | "message" | "timestamp">>,
    ) => {
      const id = Math.random().toString(36).substr(2, 9)
      const newMessage: StatusMessage = {
        id,
        type,
        message,
        timestamp: new Date(),
        ...options,
      }

      setMessages((prev) => [...prev, newMessage])
      return id
    },
    [],
  )

  const updateMessage = React.useCallback((id: string, updates: Partial<StatusMessage>) => {
    setMessages((prev) => prev.map((msg) => (msg.id === id ? { ...msg, ...updates } : msg)))
  }, [])

  const removeMessage = React.useCallback((id: string) => {
    setMessages((prev) => prev.filter((msg) => msg.id !== id))
  }, [])

  const clearMessages = React.useCallback(() => {
    setMessages([])
  }, [])

  const showSuccess = React.useCallback(
    (message: string, options?: Partial<Omit<StatusMessage, "id" | "type" | "message" | "timestamp">>) => {
      return addMessage("success", message, options)
    },
    [addMessage],
  )

  const showError = React.useCallback(
    (message: string, options?: Partial<Omit<StatusMessage, "id" | "type" | "message" | "timestamp">>) => {
      return addMessage("error", message, { persistent: true, ...options })
    },
    [addMessage],
  )

  const showInfo = React.useCallback(
    (message: string, options?: Partial<Omit<StatusMessage, "id" | "type" | "message" | "timestamp">>) => {
      return addMessage("info", message, options)
    },
    [addMessage],
  )

  const showWarning = React.useCallback(
    (message: string, options?: Partial<Omit<StatusMessage, "id" | "type" | "message" | "timestamp">>) => {
      return addMessage("warning", message, options)
    },
    [addMessage],
  )

  const showLoading = React.useCallback(
    (message: string, options?: Partial<Omit<StatusMessage, "id" | "type" | "message" | "timestamp">>) => {
      return addMessage("loading", message, { persistent: true, ...options })
    },
    [addMessage],
  )

  const renderMessages = React.useCallback(() => {
    return <StatusManager messages={messages} onDismiss={removeMessage} maxMessages={3} autoHideDelay={5000} />
  }, [messages, removeMessage])

  return {
    messages,
    addMessage,
    updateMessage,
    removeMessage,
    clearMessages,
    showSuccess,
    showError,
    showInfo,
    showWarning,
    showLoading,
    renderMessages,
  }
}
