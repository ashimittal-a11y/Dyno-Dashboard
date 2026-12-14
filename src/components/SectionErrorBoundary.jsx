import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export class SectionErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred in this section.',
    };
  }

  componentDidCatch(error, info) {
    console.error(`[SectionErrorBoundary:${this.props.sectionName || 'unknown'}]`, error, info?.componentStack);
  }

  handleRetry = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="dashboard-content">
          <div
            className="card"
            style={{
              maxWidth: '580px',
              margin: '2.5rem auto',
              padding: '2.25rem',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '0.9rem',
              border: '1px solid rgba(253, 93, 147, 0.35)',
            }}
          >
            <div
              style={{
                width: '56px',
                height: '56px',
                borderRadius: '14px',
                background: 'rgba(253, 93, 147, 0.14)',
                border: '1px solid rgba(253, 93, 147, 0.32)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fd5d93',
              }}
            >
              <AlertTriangle size={26} />
            </div>
            <h2 style={{ margin: 0, color: '#ffffff', fontSize: '1.25rem' }}>
              Unable to render this section
            </h2>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem', lineHeight: 1.55 }}>
              {this.state.errorMessage}
            </p>
            <p style={{ margin: 0, color: '#94a3b8', fontSize: '0.8rem' }}>
              Sidebar navigation remains active — you can retry this section or switch to another tab.
            </p>
            <button
              type="button"
              className="upload-btn"
              onClick={this.handleRetry}
              style={{ marginTop: '0.4rem', display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
            >
              <RefreshCw size={15} />
              Retry Section
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default SectionErrorBoundary;
