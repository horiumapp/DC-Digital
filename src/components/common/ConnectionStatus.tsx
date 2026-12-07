import { useState, useEffect, useMemo } from 'react';
import { WifiOff, RefreshCw, AlertCircle, Check, Trash2, X, AlertTriangle } from 'lucide-react';
import { useOffline } from '../../contexts/OfflineContext';
import { isConflictError } from '../../utils/syncErrors';

export default function ConnectionStatus() {
  const {
    connectionState,
    pendingCount,
    isNearCapacity,
    deadLetterCount,
    deadLetterItems,
    lastError,
    syncNow,
    retryErrors,
    retryDeadLetters,
    discardDeadLetters,
  } = useOffline();

  const [visible, setVisible] = useState(false);
  const [showOnlineBrief, setShowOnlineBrief] = useState(false);
  const [showDeadLetterModal, setShowDeadLetterModal] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isDiscarding, setIsDiscarding] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);

  const conflictCount = useMemo(
    () => deadLetterItems.filter((item) => isConflictError(item.lastError)).length,
    [deadLetterItems],
  );
  const retryableDeadLetterCount = deadLetterCount - conflictCount;
  const onlyConflicts = deadLetterCount > 0 && retryableDeadLetterCount === 0;

  useEffect(() => {
    if (connectionState === 'OFFLINE' || connectionState === 'SYNCING' || connectionState === 'ERROR' || deadLetterCount > 0) {
      setVisible(true);
      setShowOnlineBrief(false);
    } else if (connectionState === 'ONLINE') {
      if (visible || showOnlineBrief) {
        setShowOnlineBrief(true);
        setVisible(true);
        const timer = setTimeout(() => {
          setVisible(false);
          setShowOnlineBrief(false);
        }, 3000);
        return () => clearTimeout(timer);
      }
    }
  }, [connectionState, deadLetterCount, visible, showOnlineBrief]);

  const handleDiscard = async () => {
    setIsDiscarding(true);
    setActionError(null);
    try {
      await discardDeadLetters();
      setShowDeadLetterModal(false);
      setConfirmDiscard(false);
      window.location.reload();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsDiscarding(false);
    }
  };

  const handleRetry = async () => {
    setIsRetrying(true);
    try {
      await retryDeadLetters();
      setShowDeadLetterModal(false);
      await syncNow();
    } finally {
      setIsRetrying(false);
    }
  };

  if (!visible && deadLetterCount === 0) return null;

  const configs = {
    ONLINE: {
      bg: deadLetterCount > 0 ? 'bg-amber-600/95' : 'bg-emerald-600/95',
      icon: deadLetterCount > 0 ? <AlertTriangle className="w-4 h-4" /> : <Check className="w-4 h-4" />,
      text: deadLetterCount > 0
        ? onlyConflicts
          ? `Conflito entre dispositivos: ${conflictCount} item(ns) requerem revisão`
          : `Falha na sincronização: ${deadLetterCount} item(ns) requerem atenção`
        : pendingCount > 0 
        ? `Aguardando sincronização • ${pendingCount} alteração(ões) pendente(s)` 
        : 'Sincronizado • Todos os registros atualizados com a nuvem',
      action: deadLetterCount > 0 ? (
        <button
          onClick={() => setShowDeadLetterModal(true)}
          className="ml-2 px-2.5 py-0.5 bg-white/20 hover:bg-white/30 rounded text-xs font-bold transition-colors cursor-pointer"
        >
          {onlyConflicts ? 'Revisar' : 'Ver erros'}
        </button>
      ) : pendingCount > 0 ? (
        <button
          onClick={syncNow}
          className="ml-2 px-2.5 py-0.5 bg-white/20 rounded-md text-xs font-semibold hover:bg-white/30 transition-colors cursor-pointer"
        >
          Sincronizar agora
        </button>
      ) : null,
    },
    OFFLINE: {
      bg: isNearCapacity ? 'bg-amber-600/95 font-bold' : 'bg-[var(--dd-primary)]/95 border-b border-white/10',
      icon: isNearCapacity ? <AlertTriangle className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />,
      text: isNearCapacity
        ? `Atenção: Fila offline próxima do limite (${pendingCount}/5000) • Conecte-se para sincronizar!`
        : pendingCount > 0
        ? `Salvo neste dispositivo • Aguardando sincronização (${pendingCount} alteração${pendingCount > 1 ? 'ões' : ''})`
        : 'Salvo neste dispositivo • Modo offline ativo (você pode continuar trabalhando normalmente)',
      action: null,
    },
    SYNCING: {
      bg: 'bg-blue-600/95',
      icon: <RefreshCw className="w-4 h-4 animate-spin" />,
      text: pendingCount > 0 ? `Sincronizando... (${pendingCount} item${pendingCount > 1 ? 'ns' : ''})` : 'Sincronizando...',
      action: null,
    },
    ERROR: {
      bg: 'bg-rose-600/95',
      icon: <AlertCircle className="w-4 h-4" />,
      text: lastError ? `Falha na sincronização • ${lastError}` : 'Falha na sincronização',
      action: (
        <div className="flex items-center gap-1.5 ml-2">
          {lastError && (lastError.toLowerCase().includes('sessão') || lastError.toLowerCase().includes('login')) ? (
            <button
              onClick={() => { window.location.href = '/'; }}
              className="px-2.5 py-0.5 bg-white text-rose-700 rounded-md text-xs font-bold hover:bg-white/90 transition-colors cursor-pointer"
            >
              Fazer login
            </button>
          ) : (
            <button
              onClick={async () => {
                const retriedCount = await retryErrors();
                if (retriedCount === 0 && deadLetterCount > 0) {
                  setShowDeadLetterModal(true);
                }
              }}
              className="px-2.5 py-0.5 bg-white/20 rounded-md text-xs font-semibold hover:bg-white/30 transition-colors cursor-pointer"
            >
              Tentar novamente
            </button>
          )}
          {deadLetterCount > 0 && (
            <button
              onClick={() => setShowDeadLetterModal(true)}
              className="px-2.5 py-0.5 bg-white/30 hover:bg-white/40 rounded text-xs font-bold transition-colors cursor-pointer"
            >
              Ver {deadLetterCount} erro(s)
            </button>
          )}
          <button
            onClick={() => setVisible(false)}
            className="ml-2 opacity-70 hover:opacity-100 transition-opacity cursor-pointer text-xs"
            aria-label="Fechar"
          >
            ✕
          </button>
        </div>
      ),
    },
  };

  const config = configs[connectionState] || configs.OFFLINE;

  return (
    <>
      <div
        className={`
          ${config.bg} text-white text-xs font-medium
          flex items-center justify-center gap-2 px-4 py-2
          transition-all duration-300 ease-out
          shadow-sm backdrop-blur-sm
          z-40
        `}
        role="status"
        aria-live="polite"
        id="connection-status-bar"
      >
        {config.icon}
        <span>{config.text}</span>
        {config.action}

        {/* Botão fechar para OFFLINE */}
        {connectionState === 'OFFLINE' && (
          <button
            onClick={() => setVisible(false)}
            className="ml-2 opacity-70 hover:opacity-100 transition-opacity cursor-pointer"
            aria-label="Fechar"
          >
            ✕
          </button>
        )}
      </div>

      {/* Modal de Detalhes da Dead Letter Queue */}
      {showDeadLetterModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="bg-amber-600 text-white p-5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5" />
                <h3 className="text-sm font-bold">
                  {onlyConflicts
                    ? 'Conflitos entre dispositivos'
                    : conflictCount > 0
                    ? 'Pendências de sincronização'
                    : 'Erros permanentes de sincronização'}
                </h3>
              </div>
              <button
                onClick={() => setShowDeadLetterModal(false)}
                className="text-white/80 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[60vh] overflow-y-auto">
              <p className="text-xs text-slate-600 leading-relaxed">
                {onlyConflicts
                  ? 'Estes registros foram alterados em outro dispositivo e não podem ser reenviados automaticamente.'
                  : 'Os itens abaixo encontraram impedimentos que impedem a gravação automática no servidor (ex: violação de permissão, regra de negócio ou duplicidade).'}
              </p>

              {conflictCount > 0 && (
                <p className="text-xs text-slate-600">
                  Conflitos entre dispositivos não são reenviados automaticamente. Exporte uma cópia, revise os dados e descarte a pendência para carregar a versão do servidor antes de lançar novamente.
                </p>
              )}
              <button type="button" className="text-xs font-bold underline" onClick={() => {
                const url = URL.createObjectURL(new Blob([JSON.stringify(deadLetterItems, null, 2)], {type:'application/json'}));
                const link = document.createElement('a'); link.href=url; link.download='pendencias-diario.json'; link.click();
                setTimeout(() => URL.revokeObjectURL(url),1000);
              }}>Exportar cópia das pendências</button>
              <div className="space-y-2">
                {deadLetterItems.map((item, idx) => {
                  const conflict = isConflictError(item.lastError);
                  return (
                    <div key={item.id || idx} className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1">
                      <div className="flex justify-between font-bold text-slate-800 gap-2">
                        <span className="flex items-center gap-2 flex-wrap">
                          {item.table.toUpperCase()} • {item.operation}
                          <span
                            className={`px-1.5 py-0.5 rounded font-semibold text-[10px] ${
                              conflict
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-700'
                            }`}
                          >
                            {conflict ? 'Conflito entre dispositivos' : 'Erro permanente'}
                          </span>
                        </span>
                        <span className="text-slate-400 font-mono text-[10px] shrink-0">ID local: #{item.id}</span>
                      </div>
                      <p className="text-red-600 font-mono text-[11px] break-all">
                        {item.lastError}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            {actionError && (
              <div className="px-6 py-2 bg-rose-50 border-t border-rose-100 text-xs text-rose-700 font-bold">
                {actionError}
              </div>
            )}

            <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-3">
              {confirmDiscard ? (
                <div className="flex items-center justify-between w-full">
                  <span className="text-xs text-rose-600 font-bold">Confirma apagar as pendências locais?</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDiscard(false)}
                      disabled={isDiscarding}
                      className="px-3 py-1.5 border border-slate-200 text-slate-700 font-bold rounded-lg text-xs hover:bg-white transition-all cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={handleDiscard}
                      disabled={isDiscarding}
                      className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-400 text-white font-bold rounded-lg text-xs transition-all shadow-sm cursor-pointer"
                    >
                      {isDiscarding ? 'Descartando...' : 'Sim, descartar'}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => { setShowDeadLetterModal(false); setConfirmDiscard(false); setActionError(null); }}
                    className="px-4 py-2 border border-slate-200 text-slate-700 font-bold rounded-lg text-xs hover:bg-white transition-all cursor-pointer"
                  >
                    Fechar
                  </button>
                  {retryableDeadLetterCount > 0 && (
                    <button
                      type="button"
                      onClick={handleRetry}
                      disabled={isRetrying || isDiscarding}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-400 text-white font-bold rounded-lg text-xs transition-all shadow-sm cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isRetrying ? 'animate-spin' : ''}`} />
                      {isRetrying ? 'Reenviando...' : 'Tentar Novamente'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setConfirmDiscard(true)}
                    disabled={isDiscarding || isRetrying}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-red-600 hover:bg-red-700 disabled:bg-slate-400 text-white font-bold rounded-lg text-xs transition-all shadow-sm cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Descartar Pendências
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
