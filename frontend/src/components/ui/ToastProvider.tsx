import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, Info, TriangleAlert, X } from 'lucide-react'

type ToastTone = 'success' | 'error' | 'info'
type ToastItem = { id: number; message: string; tone: ToastTone }

type ToastContextValue = {
  notify: (message: string, tone?: ToastTone) => void
}

const ToastContext = createContext<ToastContextValue>({
  notify: () => {},
})

export function useToast() {
  return useContext(ToastContext)
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const idRef = useRef(1)

  const dismiss = useCallback((id: number) => {
    setItems(prev => prev.filter(item => item.id !== id))
  }, [])

  const notify = useCallback((message: string, tone: ToastTone = 'info') => {
    const id = idRef.current++
    setItems(prev => [...prev.slice(-2), { id, message, tone }])
    window.setTimeout(() => {
      setItems(prev => prev.filter(item => item.id !== id))
    }, tone === 'error' ? 6000 : 3800)
  }, [])

  const value = useMemo(() => ({ notify }), [notify])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-stack" aria-live="polite" aria-atomic="false">
        <AnimatePresence initial={false}>
          {items.map(item => (
            <motion.div
              key={item.id}
              layout
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
              className={`toast-item tone-${item.tone}`}
              role={item.tone === 'error' ? 'alert' : 'status'}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                <span className="toast-icon" style={{ display: 'inline-flex' }}>
                  {item.tone === 'success' ? (
                    <Check size={16} aria-hidden="true" />
                  ) : item.tone === 'error' ? (
                    <TriangleAlert size={16} aria-hidden="true" />
                  ) : (
                    <Info size={16} aria-hidden="true" />
                  )}
                </span>
                <span>{item.message}</span>
              </span>
              <button type="button" aria-label="Dismiss notification" onClick={() => dismiss(item.id)}>
                <X size={15} aria-hidden="true" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  )
}
