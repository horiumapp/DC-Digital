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

export default function PendenciasFrequencia() {
  const { user: _user } = useAuth();
  const [distrito, setDistrito] = useState('');
  const [_distritos, setDistritos] = useState<string[]>([]);
  const [escolaId, setEscolaId] = useState('');
  const [escolas, setEscolas] = useState<EscolaOption[]>([]);
  const [ensino, setEnsino] = useState('ENSINO FUNDAMENTAL - 1º CICLO');
  const [turno, setTurno] = useState('Matutino');
  const [tipoPendencia, setTipoPendencia] = useState('FREQUENCIA');
  const [docentes, setDocentes] = useState<PendenciaDocente[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 20;
  const [buscaDocente, setBuscaDocente] = useState('');
  const [selectedPeriodos, setSelectedPeriodos] = useState<string[]>(['1. BIMESTRE']);
  const [hasSearched, setHasSearched] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingDocentes, setLoadingDocentes] = useState(false);
  
  const periodos = [
    '1. SEMESTRE', '2. SEMESTRE', '1. BIMESTRE', '2. BIMESTRE', 
    '3. BIMESTRE', '4. BIMESTRE', 'RECUPERAÇÃO', 'ÚNICO'
  ];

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
      const { data, total } = await fetchPendenciasPorEscola(id, selectedPeriodos, page, pageSize);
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
    const matchesSearch = d.professor.toLowerCase().includes(buscaDocente.toLowerCase()) ||
      d.turma.toLowerCase().includes(buscaDocente.toLowerCase()) ||
      d.componente.toLowerCase().includes(buscaDocente.toLowerCase());
    
    const periodoFormatado = d.periodo.toUpperCase();
    // Só mostrar se o período estiver explicitamente selecionado
    const matchesPeriodo = selectedPeriodos.includes(periodoFormatado);
    
    return matchesSearch && matchesPeriodo;
  });

  const totalPages = Math.ceil(totalRecords / pageSize);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <div className="dd-card p-5 sm:p-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-[var(--dd-border)] pb-4">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-[var(--dd-ink)]">Consulta de pendências</h2>
            <StatusBadge tone="primary">Ano: {APP_CONFIG.YEAR}</StatusBadge>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="dd-btn-primary h-9 gap-2 px-4 text-xs"
          >
            <Printer className="h-4 w-4" />
            Imprimir
          </button>
        </div>

        <div className="mb-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--dd-ink-muted)]">Escola</label>
            <select
              value={escolaId}
              onChange={(e) => setEscolaId(e.target.value)}
              className="dd-select h-10 text-sm"
              disabled={loading}
            >
              {loading ? (
                <option>Carregando escolas...</option>
              ) : escolas.length > 0 ? (
                escolas.map((e) => (
                  <option key={e.id} value={e.id}>{e.nome}</option>
                ))
              ) : (
                <option>Nenhuma escola cadastrada</option>
              )}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--dd-ink-muted)]">Endereço</label>
            <input
              type="text"
              value={distrito || 'Endereço não disponível'}
              readOnly
              className="dd-input h-10 cursor-not-allowed text-sm opacity-75"
            />
          </div>
        </div>

        <div className="mb-5 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--dd-ink-muted)]">Ensino</label>
            <select
              value={ensino}
              onChange={(e) => setEnsino(e.target.value)}
              className="dd-select h-10 text-sm"
            >
              <option value="ENSINO FUNDAMENTAL - 1º CICLO">ENSINO FUNDAMENTAL - 1º CICLO</option>
              <option value="ENSINO MEDIO - MED TECNO">ENSINO MEDIO - MED TECNO</option>
              <option value="ENSINO FUNDAMENTAL - 6º A 9º ANO">ENSINO FUNDAMENTAL - 6º A 9º ANO</option>
              <option value="ENSINO MEDIO">ENSINO MEDIO</option>
              <option value="ENSINO FUNDAMENTAL - 2º CICLO 2008">ENSINO FUNDAMENTAL - 2º CICLO 2008</option>
              <option value="FUND 6º AO 9º - MED TECNO">FUND 6º AO 9º - MED TECNO</option>
              <option value="FUNDAMENTAL - AVANCAR">FUNDAMENTAL - AVANCAR</option>
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--dd-ink-muted)]">Turno</label>
            <select
              value={turno}
              onChange={(e) => setTurno(e.target.value)}
              className="dd-select h-10 text-sm"
            >
              <option value="Matutino">Matutino</option>
              <option value="Vespertino">Vespertino</option>
              <option value="Noturno">Noturno</option>
              <option value="Integral">Integral</option>
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--dd-ink-muted)]">Tipo de pendência</label>
            <select
              value={tipoPendencia}
              onChange={(e) => setTipoPendencia(e.target.value)}
              className="dd-select h-10 text-sm"
            >
              <option value="FREQUENCIA">FREQUENCIA</option>
              <option value="Conteúdo ministrado">Conteúdo ministrado</option>
            </select>
          </div>
        </div>

        <div className="mb-5 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-4">
          <label className="mb-3 block text-xs font-medium text-[var(--dd-ink-muted)]">Período</label>
          <div className="flex flex-wrap gap-x-6 gap-y-2.5">
            {periodos.map((p) => (
              <label key={p} className="flex cursor-pointer items-center gap-2">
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
                  className="h-4 w-4 rounded border-[var(--dd-border-strong)] text-[var(--dd-primary)] focus:ring-[var(--dd-primary)]"
                />
                <span className="text-sm font-medium text-[var(--dd-ink)]">{p}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--dd-border)] pt-4">
          <button
            type="button"
            onClick={handleSearch}
            className="dd-btn-primary h-10 gap-2 px-6 text-sm"
          >
            <Search className="h-4 w-4" />
            Consultar
          </button>

          <div className="text-xs text-[var(--dd-ink-muted)]">
            <span className="font-semibold text-[var(--dd-ink)]">Data da extração: </span>
            <span className="dd-tabular">
              {new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}/{APP_CONFIG.YEAR}
            </span>
          </div>
        </div>
      </div>

      <div className="dd-card overflow-hidden">
        <div className="flex flex-col justify-between gap-4 border-b border-[var(--dd-border)] p-5 sm:flex-row sm:items-center">
          <h2 className="text-base font-semibold text-[var(--dd-ink)]">Docentes</h2>
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
            <input
              type="text"
              value={buscaDocente}
              onChange={(e) => setBuscaDocente(e.target.value)}
              placeholder="Pesquisar docente..."
              className="dd-input h-10 pl-9 text-sm"
            />
          </div>
        </div>

        {loadingDocentes ? (
          <div className="p-4">
            <TableSkeleton rows={6} cols={11} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="dd-table w-full text-left">
              <thead>
                <tr>
                  <th>Professor</th>
                  <th className="whitespace-nowrap">Data lotação</th>
                  <th>Período</th>
                  <th>Turno</th>
                  <th>Ensino</th>
                  <th>Fase</th>
                  <th>Turma</th>
                  <th>Componente</th>
                  <th className="text-center">% Pend. notas</th>
                  <th className="text-center">% Pend. freq.</th>
                  <th className="text-center">% Pend. objeto</th>
                </tr>
              </thead>
              <tbody>
                {!hasSearched ? (
                  <tr>
                    <td colSpan={11} className="px-6 py-20 text-center text-sm text-[var(--dd-ink-muted)]">
                      Selecione os filtros e clique em Consultar para ver os resultados.
                    </td>
                  </tr>
                ) : docentesFiltrados.length > 0 ? (
                  docentesFiltrados.map((d, i) => (
                    <tr key={i}>
                      <td className="font-semibold text-[var(--dd-primary)]">{d.professor}</td>
                      <td className="whitespace-nowrap font-medium dd-tabular text-[var(--dd-ink-muted)]">{d.dataLotacao}</td>
                      <td className="font-semibold text-[var(--dd-ink)]">{d.periodo}</td>
                      <td>{d.turno}</td>
                      <td className="text-xs text-[var(--dd-ink-muted)]">{d.ensino}</td>
                      <td className="text-xs text-[var(--dd-ink-muted)]">{d.fase}</td>
                      <td className="font-medium text-[var(--dd-ink)]">{d.turma}</td>
                      <td className="text-xs">{d.componente}</td>
                      <td className="text-center dd-tabular">{d.pendNotas.toFixed(2)}</td>
                      <td className="text-center dd-tabular">{d.pendFreq.toFixed(2)}</td>
                      <td className="text-center dd-tabular">{d.pendObjeto.toFixed(2)}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={11} className="px-6 py-20 text-center text-sm text-[var(--dd-ink-muted)]">
                      Nenhum docente encontrado para os critérios selecionados.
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
