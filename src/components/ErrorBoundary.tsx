import React, { Component, ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export default class ErrorBoundary extends Component<Props, State> {
  declare props: Props;
  public state: State = {
    hasError: false,
    errorMessage: ''
  };

  constructor(props: Props) {
    super(props);
  }

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || 'Erro inesperado no sistema.'
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      let friendlyMessage = 'Ocorreu um erro ao carregar os dados.';
      if (this.state.errorMessage.includes('Missing or insufficient permissions')) {
        friendlyMessage =
          'Sem permissão no Firestore. Verifique se você está autenticado e se as regras de segurança foram aplicadas no console do Firebase.';
      } else if (this.state.errorMessage.includes('Quota exceeded')) {
        friendlyMessage =
          'Limite diário gratuito do Firestore atingido. A cota é renovada automaticamente à meia-noite (horário do Pacífico).';
      }

      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="bg-white rounded-3xl shadow-xl border border-rose-200 max-w-lg w-full p-7 text-center space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-rose-100 text-rose-600 mx-auto flex items-center justify-center">
              <span className="material-symbols-outlined text-[34px]">error</span>
            </div>
            <h2 className="text-2xl font-black text-slate-900">Ops! Algo deu errado</h2>
            <p className="text-sm text-slate-600 leading-relaxed">{friendlyMessage}</p>
            <details className="text-left bg-slate-100 rounded-xl p-3 text-xs font-mono text-slate-600 break-all">
              <summary className="cursor-pointer font-bold text-slate-700">Detalhes técnicos</summary>
              <p className="mt-2">{this.state.errorMessage}</p>
            </details>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm cursor-pointer transition-colors"
            >
              Recarregar Sistema
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
