import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Download, RefreshCw, Search, ShieldAlert, Users } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { carregarAlertasBuscaAtiva, type AlertaBuscaAtiva } from '../services/buscaAtivaService';
import { downloadCsvFile } from '../utils/csvImportExport';
import { sanitizeFormulaValue } from '../utils/sanitizeUtils';
import type { NivelRiscoEvasao } from '../utils/buscaAtivaUtils';
import { useToast } from '../components/common/Toast';
import { EmptyPanel, StatusBadge, TableSkeleton } from '../components/ui/UIPrimitives';

function escapeCsvCell(val: string | number | null | undefined): string {
  const safe = sanitizeFormulaValue(String(val ?? ''));
  return `"${safe.replace(/"/g, '""')}"`;
}

export default function BuscaAtiva() {
  const { user } = useAuth();
  const { showError, showSuccess, showWarning } = useToast();

  const [alertas, setAlertas] = useState<AlertaBuscaAtiva[]>([]);
  const [loading, setLoading] = useState(true);
  const [escolaFiltro, setEscolaFiltro] = useState('');
  const [turmaFiltro, setTurmaFiltro] = useState('');
  const [modalidadeFiltro, setModalidadeFiltro] = useState('');
  const [nivelFiltro, setNivelFiltro] = useState<'todos' | NivelRiscoEvasao>('todos');
  const [buscaTexto, setBuscaTexto] = useState('');

  const carregar = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const lista = await carregarAlertasBuscaAtiva(user);
      setAlertas(lista);
    } catch (err) {
      console.error('Erro ao carregar Busca Ativa:', err);
      showError('Não foi possível carregar os alertas de busca ativa.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.role, user?.escolaAtivaId]);

  const escolasOpcoes = useMemo(() => {
    const mapa = new Map<string, string>();
    alertas.forEach((a) => {
      if (a.escolaId && !mapa.has(a.escolaId)) mapa.set(a.escolaId, a.escolaNome);
    });
    return Array.from(mapa.entries())
      .map(([id, nome]) => ({ id, nome }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [alertas]);

  const turmasOpcoes = useMemo(() => {
    const mapa = new Map<string, string>();
    alertas
      .filter((a) => !escolaFiltro || a.escolaId === escolaFiltro)
      .forEach((a) => {
        if (a.turmaId && !mapa.has(a.turmaId)) mapa.set(a.turmaId, a.turmaNome);
      });
    return Array.from(mapa.entries())
      .map(([id, nome]) => ({ id, nome }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [alertas, escolaFiltro]);

  const modalidadesOpcoes = useMemo(() => {
    const set = new Set<string>();
    alertas.forEach((a) => {
      if (a.modalidadeNome) set.add(a.modalidadeNome);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [alertas]);

  const alertasFiltrados = useMemo(() => {
    const termo = buscaTexto.trim().toLowerCase();
    return alertas.filter((a) => {
      if (escolaFiltro && a.escolaId !== escolaFiltro) return false;
      if (turmaFiltro && a.turmaId !== turmaFiltro) return false;
      if (modalidadeFiltro && a.modalidadeNome !== modalidadeFiltro) return false;
      if (nivelFiltro !== 'todos' && a.nivelRisco !== nivelFiltro) return false;
      if (termo && !a.alunoNome.toLowerCase().includes(termo) && !a.turmaNome.toLowerCase().includes(termo)) {
        return false;
      }
      return true;
    });
  }, [alertas, escolaFiltro, turmaFiltro, modalidadeFiltro, nivelFiltro, buscaTexto]);

  const totais = useMemo(() => {
    let criticos = 0;
    let atencao = 0;
    alertasFiltrados.forEach((a) => {
      if (a.nivelRisco === 'critico') criticos += 1;
      else if (a.nivelRisco === 'atencao') atencao += 1;
    });
    return { total: alertasFiltrados.length, criticos, atencao };
  }, [alertasFiltrados]);

  const handleExportarCsv = () => {
    if (alertasFiltrados.length === 0) {
      showWarning('Não há registros para exportar neste filtro.');
      return;
    }
    const header = [
      'Estudante',
      'Matrícula',
      'Escola',
      'Turma',
      'Modalidade',
      'Nível de Risco',
      'Faltas Consecutivas',
      'Faltas Últimos 15 Dias',
      'Frequência (%)',
      'Justificativa',
    ]
      .map(escapeCsvCell)
      .join(';');

    const rows = alertasFiltrados.map((a) =>
      [
        a.alunoNome,
        a.matricula,
        a.escolaNome,
        a.turmaNome,
        a.modalidadeNome,
        a.nivelRisco.toUpperCase(),
        a.faltasConsecutivas,
        a.faltasUltimos15Dias,
        a.frequenciaPercentual !== null ? a.frequenciaPercentual.toFixed(1).replace('.', ',') : '—',
        a.justificativa,
      ]
        .map(escapeCsvCell)
        .join(';'),
    );

    const csv = [header, ...rows].join('\n');
    const dataStr = new Date().toISOString().split('T')[0];
    downloadCsvFile(csv, `busca_ativa_evasao_${dataStr}.csv`);
    showSuccess(`Exportados ${alertasFiltrados.length} registro(s) para CSV.`);
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-6 p-4 sm:p-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="dd-card flex items-center justify-between p-4">
          <div>
            <p className="text-xs font-medium text-[var(--dd-ink-muted)]">Alertas Críticos</p>
            <p className="mt-1 text-2xl font-bold dd-tabular text-rose-600">{totais.criticos}</p>
          </div>
          <ShieldAlert className="h-6 w-6 text-rose-600" />
        </div>
        <div className="dd-card flex items-center justify-between p-4">
          <div>
            <p className="text-xs font-medium text-[var(--dd-ink-muted)]">Em Atenção</p>
            <p className="mt-1 text-2xl font-bold dd-tabular text-amber-600">{totais.atencao}</p>
          </div>
          <AlertTriangle className="h-6 w-6 text-amber-600" />
        </div>
        <div className="dd-card flex items-center justify-between p-4">
          <div>
            <p className="text-xs font-medium text-[var(--dd-ink-muted)]">Estudantes Analisados</p>
            <p className="mt-1 text-2xl font-bold dd-tabular text-[var(--dd-ink)]">{totais.total}</p>
          </div>
          <Users className="h-6 w-6 text-[var(--dd-primary)]" />
        </div>
      </div>

      <div className="dd-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--dd-border)] pb-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--dd-ink)]">Filtros de busca ativa</h2>
            <p className="text-xs text-[var(--dd-ink-muted)]">
              Ordenado por urgência (Crítico → Atenção → Acompanhamento).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void carregar()}
              disabled={loading}
              className="dd-btn-secondary h-9 gap-2 px-3.5 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Atualizar
            </button>
            <button
              type="button"
              onClick={handleExportarCsv}
              disabled={loading || alertasFiltrados.length === 0}
              className="dd-btn-primary h-9 gap-2 px-3.5 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              Exportar CSV
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="ba-escola" className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">
              Escola
            </label>
            <select
              id="ba-escola"
              value={escolaFiltro}
              onChange={(e) => {
                setEscolaFiltro(e.target.value);
                setTurmaFiltro('');
              }}
              className="dd-select h-10 text-sm"
            >
              <option value="">Todas as escolas</option>
              {escolasOpcoes.map((e) => (
                <option key={e.id} value={e.id}>{e.nome}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="ba-turma" className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">
              Turma
            </label>
            <select
              id="ba-turma"
              value={turmaFiltro}
              onChange={(e) => setTurmaFiltro(e.target.value)}
              className="dd-select h-10 text-sm"
            >
              <option value="">Todas as turmas</option>
              {turmasOpcoes.map((t) => (
                <option key={t.id} value={t.id}>{t.nome}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="ba-modalidade" className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">
              Modalidade
            </label>
            <select
              id="ba-modalidade"
              value={modalidadeFiltro}
              onChange={(e) => setModalidadeFiltro(e.target.value)}
              className="dd-select h-10 text-sm"
            >
              <option value="">Todas as modalidades</option>
              {modalidadesOpcoes.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="ba-nivel" className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">
              Nível de risco
            </label>
            <select
              id="ba-nivel"
              value={nivelFiltro}
              onChange={(e) => setNivelFiltro(e.target.value as 'todos' | NivelRiscoEvasao)}
              className="dd-select h-10 text-sm"
            >
              <option value="todos">Todos os níveis</option>
              <option value="critico">Crítico</option>
              <option value="atencao">Atenção</option>
              <option value="baixo">Baixo / Informativo</option>
            </select>
          </div>

          <div>
            <label htmlFor="ba-busca" className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">
              Pesquisar estudante
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
              <input
                id="ba-busca"
                type="text"
                value={buscaTexto}
                onChange={(e) => setBuscaTexto(e.target.value)}
                placeholder="Nome ou turma..."
                className="dd-input h-10 pl-9 text-sm"
              />
            </div>
          </div>
        </div>
      </div>

      <div className="dd-card overflow-hidden">
        {loading ? (
          <div className="p-5">
            <TableSkeleton rows={6} cols={6} />
          </div>
        ) : alertasFiltrados.length === 0 ? (
          <div className="p-6">
            <EmptyPanel
              icon={<Users className="h-5 w-5" />}
              title="Nenhum alerta encontrado"
              description="Não há estudantes correspondentes aos filtros selecionados."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="dd-table w-full text-left text-sm">
              <thead>
                <tr>
                  <th>Estudante</th>
                  <th>Escola / Turma</th>
                  <th className="text-center">Risco</th>
                  <th className="text-center">Faltas Consec.</th>
                  <th className="text-center">Faltas 15d</th>
                  <th className="text-center">Frequência</th>
                  <th>Justificativa</th>
                </tr>
              </thead>
              <tbody>
                {alertasFiltrados.map((item) => (
                  <tr key={`${item.turmaId}-${item.alunoId}`}>
                    <td>
                      <div className="font-semibold text-[var(--dd-ink)]">{item.alunoNome}</div>
                      <div className="text-xs text-[var(--dd-ink-muted)] dd-tabular">Mat. {item.matricula}</div>
                    </td>
                    <td>
                      <div className="font-medium text-[var(--dd-ink)]">{item.turmaNome}</div>
                      <div className="text-xs text-[var(--dd-ink-muted)]">{item.escolaNome}</div>
                    </td>
                    <td className="text-center">
                      {item.nivelRisco === 'critico' ? (
                        <StatusBadge tone="danger">Crítico</StatusBadge>
                      ) : item.nivelRisco === 'atencao' ? (
                        <StatusBadge tone="warning">Atenção</StatusBadge>
                      ) : (
                        <StatusBadge tone="neutral">{item.apenasInformativo ? 'Informativo' : 'Baixo'}</StatusBadge>
                      )}
                    </td>
                    <td className="text-center font-bold dd-tabular">{item.faltasConsecutivas}</td>
                    <td className="text-center dd-tabular">{item.faltasUltimos15Dias}</td>
                    <td className="text-center font-semibold dd-tabular">
                      {item.frequenciaPercentual !== null
                        ? `${item.frequenciaPercentual.toFixed(1).replace('.', ',')}%`
                        : '—'}
                    </td>
                    <td className="max-w-xs text-xs text-[var(--dd-ink-secondary)]">{item.justificativa}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
