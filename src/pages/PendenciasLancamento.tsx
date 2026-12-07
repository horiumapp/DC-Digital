import { useState, useEffect } from 'react';
import { Printer, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { fetchPendenciasPorEscola, type PendenciaDocente } from '../services/pendenciasService';
import { APP_CONFIG } from '../config/appConfig';
import { StatusBadge, TableSkeleton } from '../components/ui/UIPrimitives';

interface EscolaOption {
  id: string;
  nome: string;
  distrito?: string;
}

export default function PendenciasLancamento() {
  const { user } = useAuth();
  const [distrito, setDistrito] = useState('');
  const [distritos, setDistritos] = useState<string[]>([]);
  const [escolaId, setEscolaId] = useState('');
  const [escolas, setEscolas] = useState<EscolaOption[]>([]);
  const [docentes, setDocentes] = useState<PendenciaDocente[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 20;
  const [buscaDocente, setBuscaDocente] = useState('');
  const [selectedPeriodos, setSelectedPeriodos] = useState<string[]>(['1. BIMESTRE']);
  const [hasSearched, setHasSearched] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingDocentes, setLoadingDocentes] = useState(false);
  
  const periodos = APP_CONFIG.PERIODOS.map(p => p.label);

  useEffect(() => {
     
    fetchInitialData();
  }, []);

  useEffect(() => {
    if (escolaId) {
      // Atualizar o endereço (distrito) automaticamente com base na escola selecionada
      const escolaSelecionada = escolas.find(e => e.id === escolaId);
      if (escolaSelecionada && escolaSelecionada.distrito) {
         
        setDistrito(escolaSelecionada.distrito);
      }
    }
  }, [escolaId, escolas]);

  useEffect(() => {
    if (hasSearched) {
       
      fetchDocentes(escolaId, currentPage);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage]);

  const fetchInitialData = async () => {
    setLoading(true);
    try {
      const { data: escolasData } = await supabase
        .from('escolas')
        .select('id, nome, distrito')
        .order('nome');
      
      if (escolasData) {
        setEscolas(escolasData);
        // Extrair distritos únicos e adicionar 'TODOS'
        const uniqueDistritos = Array.from(new Set(escolasData.map(e => e.distrito).filter(Boolean))) as string[];
        const distritosComTodos = ['TODOS', ...uniqueDistritos.sort()];
        setDistritos(distritosComTodos);
        setDistrito('TODOS');
        if (escolasData.length > 0) setEscolaId(escolasData[0].id);
      }
    } catch (err) {
      console.error('Erro ao carregar dados iniciais:', err);
    }
    setLoading(false);
  };

   const fetchDocentes = async (id: string, page: number = 1) => {
     if (!id) return;
     setHasSearched(true);
     setLoadingDocentes(true);
     try {
       // Se o usuário logado for PROFESSOR, passamos o e-mail dele para filtrar apenas as SUAS turmas em todas as escolas ou na escola selecionada
       const professorEmail = (user?.role === 'PROFESSOR') ? user.email : undefined;
       const { data, total } = await fetchPendenciasPorEscola(id, selectedPeriodos, page, pageSize, professorEmail);
       setDocentes(data);
       setTotalRecords(total);
     } catch (err) {
       console.error('Erro ao buscar docentes:', err);
     } finally {
       setLoadingDocentes(false);
     }
   };

  const handleSearch = () => {
    setCurrentPage(1);
    fetchDocentes(escolaId, 1);
  };

  const _escolasPorDistrito = (!distrito || distrito === 'TODOS') ? escolas : escolas.filter(e => e.distrito === distrito);

  const docentesFiltrados = docentes.filter(d => {
    const searchLower = buscaDocente.toLowerCase();
    return d.professor.toLowerCase().includes(searchLower) ||
      d.turma.toLowerCase().includes(searchLower) ||
      d.fase.toLowerCase().includes(searchLower) ||
      d.componente.toLowerCase().includes(searchLower);
  });

  const totalPages = Math.ceil(totalRecords / pageSize);

  return (
    <div className="mx-auto max-w-[1600px] space-y-6 p-4 sm:p-6">
      <div className="dd-card p-5 sm:p-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-[var(--dd-border)] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)]">
              <Search className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[var(--dd-ink)]">Parâmetros de consulta</h2>
              <p className="text-xs text-[var(--dd-ink-muted)]">Filtre unidade escolar, distrito e períodos letivos.</p>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <StatusBadge tone="primary">Ano: {APP_CONFIG.YEAR}</StatusBadge>
            <button
              type="button"
              onClick={() => window.print()}
              className="dd-btn-secondary h-9 gap-2 px-4 text-xs"
            >
              <Printer className="h-4 w-4" />
              Imprimir relatório
            </button>
          </div>
        </div>

        <div className="mb-6 grid grid-cols-1 gap-5 md:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--dd-ink-muted)]">Unidade escolar</label>
            <select
              value={escolaId}
              onChange={(e) => setEscolaId(e.target.value)}
              className="dd-select h-10 text-sm"
              disabled={loading}
            >
              {loading ? (
                <option>Carregando unidades...</option>
              ) : (
                <>
                  <option value="TODAS">TODAS AS UNIDADES</option>
                  {escolas.map((e) => (
                    <option key={e.id} value={e.id}>{e.nome}</option>
                  ))}
                </>
              )}
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--dd-ink-muted)]">Distrito / localidade</label>
            {escolaId === 'TODAS' ? (
              <select
                value={distrito}
                onChange={(e) => setDistrito(e.target.value)}
                className="dd-select h-10 text-sm"
              >
                {distritos.map((d) => (
                  <option key={d} value={d}>{d === 'TODOS' ? 'TODOS OS DISTRITOS' : d}</option>
                ))}
              </select>
            ) : (
              <input
                value={distrito || 'GERAL'}
                readOnly
                className="dd-input h-10 cursor-not-allowed text-sm opacity-75"
              />
            )}
          </div>
        </div>

        <div className="mb-6 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-4">
          <label className="mb-3 block text-xs font-medium text-[var(--dd-ink-muted)]">Períodos de referência</label>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            {periodos.map((p) => (
              <label key={p} className="group flex cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={selectedPeriodos.includes(p)}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedPeriodos([...selectedPeriodos, p]);
                    } else {
                      setSelectedPeriodos(selectedPeriodos.filter(item => item !== p));
                    }
                  }}
                  className="h-4 w-4 cursor-pointer rounded border-[var(--dd-border-strong)] text-[var(--dd-primary)] focus:ring-[var(--dd-primary)]"
                />
                <span className="text-sm font-medium text-[var(--dd-ink)] transition-colors group-hover:text-[var(--dd-primary)]">{p}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--dd-border)] pt-4">
          <button
            type="button"
            onClick={handleSearch}
            disabled={loadingDocentes}
            className="dd-btn-primary h-10 gap-2 px-6 text-sm"
          >
            {loadingDocentes ? (
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            {loadingDocentes ? 'Processando...' : 'Consultar pendências'}
          </button>

          <div className="text-left sm:text-right">
            <div className="text-xs font-medium text-[var(--dd-ink-subtle)]">Última atualização</div>
            <div className="text-sm font-semibold dd-tabular text-[var(--dd-ink)]">
              {new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}/{APP_CONFIG.YEAR}
            </div>
          </div>
        </div>
      </div>

      <div className="dd-card overflow-hidden">
        <div className="flex flex-col justify-between gap-4 border-b border-[var(--dd-border)] p-5 md:flex-row md:items-center">
          <div>
            <h2 className="text-base font-semibold text-[var(--dd-ink)]">Docentes e alocações</h2>
            <p className="mt-0.5 text-xs text-[var(--dd-ink-muted)]">Lista de pendências por componente curricular e turma</p>
          </div>
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
            <input
              type="text"
              value={buscaDocente}
              onChange={(e) => setBuscaDocente(e.target.value)}
              placeholder="Pesquisar por docente, turma ou componente..."
              className="dd-input h-10 pl-9 text-sm"
            />
          </div>
        </div>

        {loadingDocentes ? (
          <div className="p-4">
            <TableSkeleton rows={6} cols={9} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="dd-table w-full text-left">
              <thead>
                <tr>
                  <th>Docente responsável</th>
                  <th>Período</th>
                  <th>Fase</th>
                  <th className="text-center">Turma</th>
                  <th>Turno</th>
                  <th>Componente curricular</th>
                  <th className="text-center">% Pend. notas</th>
                  <th className="text-center">% Pend. freq.</th>
                  <th className="text-center">% Pend. conteúdo</th>
                </tr>
              </thead>
              <tbody>
                {!hasSearched ? (
                  <tr>
                    <td colSpan={9} className="px-6 py-20 text-center">
                      <div className="flex flex-col items-center gap-3">
                        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--dd-surface-alt)] text-[var(--dd-ink-subtle)]">
                          <Search className="h-6 w-6" />
                        </div>
                        <span className="text-sm font-medium text-[var(--dd-ink-muted)]">
                          Defina os parâmetros e clique em Consultar pendências
                        </span>
                      </div>
                    </td>
                  </tr>
                ) : docentesFiltrados.length > 0 ? (
                  docentesFiltrados.map((d, i) => {
                    const renderPendency = (val: number) => {
                      const isHigh = val > 0;
                      return (
                        <StatusBadge tone={isHigh ? 'danger' : 'success'}>
                          <span className="dd-tabular">{val.toFixed(2).replace('.', ',')}%</span>
                        </StatusBadge>
                      );
                    };

                    return (
                      <tr key={i}>
                        <td className="font-semibold text-[var(--dd-primary)]">{d.professor}</td>
                        <td className="text-xs font-medium text-[var(--dd-ink-muted)]">{d.periodo}</td>
                        <td className="text-xs text-[var(--dd-ink-muted)]">{d.fase}</td>
                        <td className="text-center text-sm font-semibold text-[var(--dd-ink)]">{d.turma}</td>
                        <td className="text-xs text-[var(--dd-ink-muted)]">{d.turno}</td>
                        <td className="text-xs font-medium text-[var(--dd-ink)]">{d.componente}</td>
                        <td className="text-center">{renderPendency(d.pendNotas)}</td>
                        <td className="text-center">{renderPendency(d.pendFreq)}</td>
                        <td className="text-center">{renderPendency(d.pendObjeto)}</td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={9} className="px-6 py-20 text-center text-sm text-[var(--dd-ink-muted)]">
                      Nenhum registro encontrado para os filtros selecionados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {hasSearched && !loadingDocentes && totalRecords > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-5 py-3.5">
            <div className="text-xs font-medium dd-tabular text-[var(--dd-ink-muted)]">
              Mostrando <strong className="text-[var(--dd-ink)]">{(currentPage - 1) * pageSize + 1}</strong> a{' '}
              <strong className="text-[var(--dd-ink)]">{Math.min(currentPage * pageSize, totalRecords)}</strong> de{' '}
              <strong className="text-[var(--dd-ink)]">{totalRecords}</strong> registros
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="dd-btn-secondary h-8 px-3 text-xs"
              >
                Anterior
              </button>
              <div className="flex items-center gap-1">
                {[...Array(totalPages)].map((_, i) => (
                  <button
                    type="button"
                    key={i}
                    onClick={() => setCurrentPage(i + 1)}
                    className={`h-8 w-8 rounded-lg text-xs font-semibold dd-tabular transition-colors ${
                      currentPage === i + 1
                        ? 'bg-[var(--dd-primary-solid)] text-[var(--dd-primary-fg)]'
                        : 'text-[var(--dd-ink-muted)] hover:bg-[var(--dd-surface)]'
                    }`}
                  >
                    {i + 1}
                  </button>
                )).slice(Math.max(0, currentPage - 3), Math.min(totalPages, currentPage + 2))}
              </div>
              <button
                type="button"
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="dd-btn-secondary h-8 px-3 text-xs"
              >
                Próxima
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
