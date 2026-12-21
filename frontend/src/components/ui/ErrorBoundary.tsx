import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'

type Props = {
  children: ReactNode
  fallbackTitle?: string
}

type State = { hasError: boolean; message: string }

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Unexpected display error.' }
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    /* Handled gracefully in fallback UI. */
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return (
      <section className="panel error-boundary-card" role="alert">
        <div className="error-boundary-head">
          <AlertTriangle size={20} aria-hidden="true" />
          <h2>{this.props.fallbackTitle || 'This section could not load'}</h2>
        </div>
        <p className="hint">{this.state.message}</p>
        <button
          type="button"
          className="secondary"
          onClick={() => this.setState({ hasError: false, message: '' })}
        >
          <RefreshCw size={15} aria-hidden="true" /> Try again
        </button>
      </section>
    )
  }
}
