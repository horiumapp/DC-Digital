import { useState, useEffect, useMemo } from 'react';
import { ArrowLeft, Printer, Search, BookOpen, Unlock, Lock } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTurma, Avaliacao } from '../contexts/TurmaContext';
import { useAuth } from '../contexts/AuthContext';
import * as OfflineTurmaService from '../services/turmaServiceOffline';
import { supabase } from '../lib/supabase';
import TurmaHeaderInfo from '../components/common/TurmaHeaderInfo';
import { APP_CONFIG, getBimestreAtual } from '../config/appConfig';
import { getBimestreNumero } from '../utils/dateUtils';
import { classeElipseNota, corNota, limitePontosBimestre } from '../utils/corNota';
import { getEscolaLogo, LOGO_PADRAO_SEMED } from '../utils/escolaUtils';
import { Modal, StatusBadge } from '../components/ui/UIPrimitives';
import { SolicitacoesReaberturaPanel } from '../components/SolicitacoesReaberturaPanel';

export default function AparataDetalhes() {
  const { turmaAtiva, alunos, avaliacoes, lancamentos, fechamentos, salvarFechamento } = useTurma();
  const { user: _user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const periodoQuery = searchParams.get('periodo');
  const disciplinaQuery = searchParams.get('disciplina');
  const componenteAtivo = disciplinaQuery || turmaAtiva?.componente || 'POLIVALENTE';
  
  const bimestres = APP_CONFIG.PERIODOS.filter(p => p.id.includes('BIMESTRE') || p.id.toUpperCase().includes('RECUPERA'));
  const bimestreInfo = bimestres.find(b => b.id === periodoQuery) || getBimestreAtual() || bimestres[0];
  const isPeriodoRecuperacao = bimestreInfo.id.toUpperCase().includes('RECUPERA');

  const [search, setSearch] = useState('');
  const [faltasMap, setFaltasMap] = useState<Record<string, number>>({});
  const [fechamentosLocais, setFechamentosLocais] = useState<Record<string, boolean>>({});
  const [disciplinasTurma, setDisciplinasTurma] = useState<string[]>([]);
  const [disciplinaEscolhidaReabrir, setDisciplinaEscolhidaReabrir] = useState<string>(componenteAtivo);
  const [isReabrirModalOpen, setIsReabrirModalOpen] = useState(false);
  const [escopoReabertura, setEscopoReabertura] = useState<'COMPONENTE' | 'TODAS'>('COMPONENTE');
  const [reabrindo, setReabrindo] = useState(false);
  const [isFecharModalOpen, setIsFecharModalOpen] = useState(false);
  const [fechando, setFechando] = useState(false);
  const [avaliacoesComponente, setAvaliacoesComponente] = useState<Avaliacao[]>(avaliacoes);
  const [logoEscola, setLogoEscola] = useState(() => getEscolaLogo({ nome: turmaAtiva?.escola }));

  useEffect(() => {
    const nome = turmaAtiva?.escola;
    const escolaId = turmaAtiva?.escola_id;
    setLogoEscola(getEscolaLogo({ nome }));
    if (!escolaId) return;
    let ativo = true;
    void (async () => {
      try {
        const { data } = await supabase
          .from('escolas')
          .select('logo_url, nome')
          .eq('id', escolaId)
          .maybeSingle();
        if (!ativo || !data) return;
        setLogoEscola(getEscolaLogo({ logo_url: data.logo_url, nome: data.nome || nome }));
      } catch {
        /* mantém o logo local pelo nome da escola */
      }
    })();
    return () => { ativo = false; };
  }, [turmaAtiva?.escola, turmaAtiva?.escola_id]);

  useEffect(() => {
    setAvaliacoesComponente(avaliacoes);
  }, [avaliacoes]);

  useEffect(() => {
    async function carregarFechamentosEDisciplinas() {
      if (!turmaAtiva) return;
      const rawId = turmaAtiva.id.toString().split('||')[0];
      try {
        const [fechs, discs, avsResult] = await Promise.all([
          OfflineTurmaService.fetchFechamentos(rawId, componenteAtivo),
          OfflineTurmaService.fetchDisciplinasDaTurma(rawId),
          OfflineTurmaService.fetchAvaliacoes(rawId, componenteAtivo)
        ]);
        setFechamentosLocais(fechs);
        setDisciplinasTurma(discs);
        if (avsResult && avsResult.avaliacoes && avsResult.avaliacoes.length > 0) {
          setAvaliacoesComponente(avsResult.avaliacoes);
        }
      } catch (err) {
        console.error('Erro ao carregar fechamentos e disciplinas:', err);
      }
    }
    carregarFechamentosEDisciplinas();
  }, [turmaAtiva, componenteAtivo]);

  // Buscar histórico de faltas para todos os alunos da turma filtrados pelo período da aparata.
  // O serviço offline-first devolve o cache local quando não há conexão, incluindo registros pending.
  useEffect(() => {
    async function fetchFaltas() {
      if (!turmaAtiva) return;
      try {
        const rawId = turmaAtiva.id.toString().split('||')[0];
        const frequenciasAtuais = await OfflineTurmaService.fetchAllFrequencias(rawId, componenteAtivo);
        const alunosDaTurma = new Set(alunos.map(aluno => String(aluno.id)));
        if (alunosDaTurma.size === 0) {
          setFaltasMap({});
          return;
        }
        // Histórico permanece na turma de origem; para o aparata, consolidamos por aluno no período do bimestre.
        const { data: frequenciasHistoricas } = await supabase
          .from('frequencias')
          .select('data, aluno_id, tempo, status, disciplina')
          .in('aluno_id', [...alunosDaTurma])
          .eq('disciplina', componenteAtivo)
          .gte('data', bimestreInfo.dataInicio)
          .lte('data', bimestreInfo.dataFim)
          .in('status', ['F', 'FJ']);
        // O retorno do servidor não contém lançamentos ainda pendentes na fila offline.
        // Unir as duas fontes (deduplicando pelo registro) evita que faltas locais
        // desapareçam da Aparata assim que o servidor responde.
        const registrosPorChave = new Map<string, { data: string; aluno_id: string; tempo?: string; status: string; disciplina?: string }>();
        const todosRegistros: { data: string; aluno_id: string; tempo?: string; status: string; disciplina?: string }[] = [
          ...(frequenciasHistoricas || []).map(f => ({
            data: f.data,
            aluno_id: f.aluno_id,
            tempo: f.tempo ?? undefined,
            status: f.status,
            disciplina: f.disciplina ?? undefined,
          })),
          ...frequenciasAtuais.map(f => ({
            data: f.data,
            aluno_id: f.aluno_id,
            tempo: f.tempo ?? undefined,
            status: f.status,
            disciplina: f.disciplina ?? undefined,
          })),
        ];
        todosRegistros.forEach(registro => {
          const chave = `${registro.aluno_id}|${registro.data}|${registro.tempo ?? ''}|${registro.disciplina ?? ''}`;
          registrosPorChave.set(chave, registro);
        });
        const map: Record<string, number> = {};
        const pStart = new Date(bimestreInfo.dataInicio + 'T00:00:00');
        const pEnd = new Date(bimestreInfo.dataFim + 'T23:59:59');

        registrosPorChave.forEach(f => {
          // turma e disciplina são filtradas pelo serviço; os demais filtros são
          // aplicados aqui para manter o escopo da Aparata.
          if (!alunosDaTurma.has(String(f.aluno_id))) return;
          if (f.disciplina !== componenteAtivo) return;
          if (f.status !== 'F' && f.status !== 'FJ') return;
          if (!f.data) return;

          const dataFreq = new Date(f.data + 'T12:00:00'); // Evitar fuso horário
          if (dataFreq >= pStart && dataFreq <= pEnd) {
            map[f.aluno_id] = (map[f.aluno_id] || 0) + 1;
          }
        });
        setFaltasMap(map);
      } catch (err) {
        console.error('Erro ao buscar faltas totais:', err);
      }
    }
    fetchFaltas();
  }, [turmaAtiva, alunos, bimestreInfo, componenteAtivo]);

  // Cálculo de Aulas Dadas (Lançamentos únicos de frequência)
  const aulasDadas = useMemo(() => {
    if (!lancamentos) return 0;
    const uniq = new Set(lancamentos.filter(l => l.tipo === 'frequencia').map(l => `${l.data}|${l.tempo}`));
    return uniq.size;
  }, [lancamentos]);

  // Quantidade real de avaliações feitas no período para o componente
  const targetBimestreNum = useMemo(() => {
    if (isPeriodoRecuperacao) return null;
    return getBimestreNumero(bimestreInfo.id) ?? getBimestreNumero(bimestreInfo.nome) ?? getBimestreNumero(bimestreInfo.label) ?? 1;
  }, [bimestreInfo, isPeriodoRecuperacao]);

  const principalAvs = useMemo(() => {
    const lista = avaliacoesComponente && avaliacoesComponente.length > 0 ? avaliacoesComponente : avaliacoes;
    return (lista || []).filter(a => {
      // Excluir 2ª chamada e sub-avaliações
      if (a.parent_id) return false;
      if (!isPeriodoRecuperacao && a.tipo && (a.tipo.startsWith('RP') || a.tipo.includes('CH') || a.tipo.toLowerCase().includes('recupera') || a.tipo.toLowerCase().includes('chamada'))) {
        return false;
      }
      // Filtrar pelo componente ativo se aplicável
      if (a.disciplina && componenteAtivo && a.disciplina !== componenteAtivo && componenteAtivo !== 'POLIVALENTE') {
        return false;
      }
      if (isPeriodoRecuperacao) {
        const bimUpper = (a.bimestre || '').toUpperCase();
        if (bimUpper.includes('RECUPERA')) return true;
        if (a.data && bimestreInfo.dataInicio && bimestreInfo.dataFim) {
          return a.data >= bimestreInfo.dataInicio && a.data <= bimestreInfo.dataFim;
        }
        return false;
      }
      // Filtrar pelo bimestre da aparata
      const avNum = getBimestreNumero(a.bimestre || '') ?? getBimestreNumero(a.data);
      if (avNum !== null && targetBimestreNum !== null) {
        return avNum === targetBimestreNum;
      }
      if (a.data && bimestreInfo.dataInicio && bimestreInfo.dataFim) {
        return a.data >= bimestreInfo.dataInicio && a.data <= bimestreInfo.dataFim;
      }
      return true;
    });
  }, [avaliacoesComponente, avaliacoes, componenteAtivo, targetBimestreNum, bimestreInfo, isPeriodoRecuperacao]);

  const avsFeitas = principalAvs.length;

  const hoje = new Date();
  const dataHoje = `${hoje.getDate().toString().padStart(2, '0')}/${(hoje.getMonth() + 1).toString().padStart(2, '0')}/${hoje.getFullYear()}`;

  const alunosDetalhados = useMemo(() => {
    const listaGeral = avaliacoesComponente && avaliacoesComponente.length > 0 ? avaliacoesComponente : avaliacoes;

    return (alunos || []).map((aluno, index) => {
      // Cálculo da Soma Parcial (considerando as notas, 2ª chamada e eventuais recuperações)
      let somaParcial = '0,00';
      if (principalAvs.length > 0) {
        let soma = 0;
        principalAvs.forEach(av => {
          const rp = listaGeral.find(a => String(a.parent_id) === String(av.id) && (a.tipo?.includes('RP') || a.tipo?.toLowerCase().includes('recupera')));
          const ch = listaGeral.find(a => String(a.parent_id) === String(av.id) && (a.tipo?.includes('2CH') || a.tipo?.includes('CH') || a.tipo?.toLowerCase().includes('chamada')));
          const valAvStr = aluno.notas?.[av.id];
          const valChStr = ch ? aluno.notas?.[ch.id] : undefined;
          const valRpStr = rp ? aluno.notas?.[rp.id] : undefined;
          
          const valAv = valAvStr ? parseFloat(String(valAvStr).replace(',', '.')) : 0;
          const valCh = valChStr ? parseFloat(String(valChStr).replace(',', '.')) : 0;
          const valRp = valRpStr ? parseFloat(String(valRpStr).replace(',', '.')) : 0;
          
          soma += Math.max(isNaN(valAv) ? 0 : valAv, isNaN(valCh) ? 0 : valCh, isNaN(valRp) ? 0 : valRp);
        });
        somaParcial = soma.toFixed(2).replace('.', ',');
      }
      
      const faltas = faltasMap[aluno.id] || 0;

      return {
        ...aluno,
        n: index + 1,
        matricula: aluno.matricula, 
        somaParcial,
        faltas
      };
    });
  }, [alunos, principalAvs, avaliacoesComponente, avaliacoes, faltasMap]);

  const alunosFiltrados = alunosDetalhados.filter(a =>
    search === '' ||
    a.nome.toLowerCase().includes(search.toLowerCase()) ||
    a.matricula.includes(search)
  );

  if (!turmaAtiva) {
    return (
      <div className="portal-data-module min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white p-8 rounded-2xl shadow-lg border border-slate-200 text-center max-w-md w-full">
          <div className="w-16 h-16 bg-[#eef2ff] text-[var(--dd-primary)] rounded-full flex items-center justify-center mx-auto mb-4">
            <BookOpen className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold text-slate-800 mb-2">Nenhuma turma selecionada</h2>
          <Link to="/diario" className="inline-flex items-center justify-center gap-2 w-full px-6 py-3 bg-[var(--dd-primary)] text-white font-bold rounded-xl hover:bg-[var(--dd-primary-hover)] transition shadow-lg shadow-[var(--dd-primary)]/20 mt-4">
            <ArrowLeft className="w-5 h-5" /> Voltar ao Diário
          </Link>
        </div>
      </div>
    );
  }

  const periodo = bimestreInfo.nome;
  const meses = `${new Date(bimestreInfo.dataInicio).toLocaleDateString('pt-BR', { month: 'long' })} - ${new Date(bimestreInfo.dataFim).toLocaleDateString('pt-BR', { month: 'long' })}`;

  const isAparataFechada = !!fechamentos[bimestreInfo.id] || !!fechamentosLocais[bimestreInfo.id];

  const handleFecharAparata = () => {
    setIsFecharModalOpen(true);
  };

  const handleConfirmarFechamento = async () => {
    setFechando(true);
    try {
      // Só fecha o modal e sai da tela quando a gravação realmente aconteceu;
      // antes a navegação ocorria mesmo em erro e o usuário perdia o aviso.
      const gravado = await salvarFechamento(bimestreInfo.id, 'FECHADO', componenteAtivo);
      if (gravado) {
        setIsFecharModalOpen(false);
        navigate(-1);
      }
    } catch (err) {
      console.error('Erro ao fechar aparata:', err);
    } finally {
      setFechando(false);
    }
  };

  const handleReabrirAparata = () => {
    setIsReabrirModalOpen(true);
  };

  const handleConfirmarReabertura = async () => {
    setReabrindo(true);
    try {
      const gravado = escopoReabertura === 'TODAS'
        ? await salvarFechamento(bimestreInfo.id, 'ABERTO', 'TODAS')
        : await salvarFechamento(bimestreInfo.id, 'ABERTO', disciplinaEscolhidaReabrir || componenteAtivo);
      if (!gravado) return;
      setIsReabrirModalOpen(false);
      navigate(-1);
    } catch (err) {
      console.error('Erro ao reabrir aparata:', err);
    } finally {
      setReabrindo(false);
    }
  };

  const canReabrir =
    _user?.role === 'ADMIN' ||
    _user?.role === 'GESTOR_SEMEC' ||
    ((_user?.role === 'GESTOR' || _user?.role === 'SECRETARIO') &&
      Boolean(_user?.escola_id && turmaAtiva?.escola_id && _user.escola_id === turmaAtiva.escola_id));

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <div className="no-print space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="dd-btn-secondary h-9 gap-1.5 px-3 text-xs"
            >
              <ArrowLeft className="h-4 w-4" />
              Voltar
            </button>
            <h2 className="font-[family-name:var(--font-display)] text-lg font-semibold text-[var(--dd-ink)] sm:text-xl">
              Detalhes da movimentação
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="success">Ano: {APP_CONFIG.YEAR}</StatusBadge>
            <StatusBadge tone="primary">Período: {bimestreInfo.id}</StatusBadge>
          </div>
        </div>

        <div className="dd-card space-y-6 p-5 sm:p-6">
          <TurmaHeaderInfo turmaAtiva={turmaAtiva} />

          <div>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <h3 className="text-base font-semibold text-[var(--dd-ink)]">Detalhes da movimentação</h3>
                <StatusBadge tone={isAparataFechada ? 'danger' : 'success'}>
                  {isAparataFechada ? 'FECHADA' : 'ABERTURA'}
                </StatusBadge>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="dd-btn-primary h-9 gap-2 px-4 text-xs"
                >
                  <Printer className="h-4 w-4" />
                  Imprimir
                </button>
                {!isAparataFechada && (
                  <button
                    type="button"
                    onClick={handleFecharAparata}
                    className="dd-btn-secondary h-9 gap-2 px-4 text-xs"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    Fechar aparata
                  </button>
                )}
                {isAparataFechada && canReabrir && (
                  <button
                    type="button"
                    onClick={handleReabrirAparata}
                    className="dd-btn-secondary h-9 gap-2 border-[var(--dd-success)]/40 bg-[var(--dd-success-soft)] px-4 text-xs text-[var(--dd-success)]"
                  >
                    <Unlock className="h-3.5 w-3.5" />
                    Reabrir aparata
                  </button>
                )}
              </div>
            </div>

            {turmaAtiva && (
              <div className="mb-4">
                <SolicitacoesReaberturaPanel
                  turmaId={turmaAtiva.id.toString().split('||')[0]}
                  disciplina={componenteAtivo}
                  periodo={bimestreInfo.id}
                  isFechado={isAparataFechada}
                  canGerenciar={canReabrir}
                  userId={_user?.id}
                />
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-subtle)]">Período</label>
                <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-3 py-2 text-sm text-[var(--dd-ink)]">{periodo}</div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-subtle)]">Componente</label>
                <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-3 py-2 text-sm font-semibold text-[var(--dd-ink)]">{componenteAtivo}</div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-subtle)]">Ensino</label>
                <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-3 py-2 text-sm text-[var(--dd-ink)]">{turmaAtiva.ensino}</div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-subtle)]">Fase/Turma</label>
                <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-3 py-2 text-sm text-[var(--dd-ink)]">{turmaAtiva.fase}</div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-subtle)]">Mês(es)</label>
                <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-3 py-2 text-sm text-[var(--dd-ink)]">{meses}</div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-subtle)]">Ano letivo</label>
                <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-3 py-2 text-sm dd-tabular text-[var(--dd-ink)]">{APP_CONFIG.YEAR}</div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-subtle)]">Data</label>
                <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-3 py-2 text-sm dd-tabular text-[var(--dd-ink)]">{dataHoje}</div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-subtle)]">Operação</label>
                <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-3 py-2 text-sm font-semibold text-[var(--dd-ink)]">
                  {isAparataFechada ? 'FECHADA' : 'ABERTURA'}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-subtle)]">Aulas dadas</label>
                <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-3 py-2 text-sm font-semibold dd-tabular text-[var(--dd-ink)]">{aulasDadas}</div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-subtle)]" title="Quantidade real de avaliações feitas no bimestre">Qtde de AVs Feitas</label>
                <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-3 py-2 text-sm font-semibold dd-tabular text-[var(--dd-ink)]">{avsFeitas}</div>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-subtle)]">Usuário</label>
                <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-3 py-2 text-sm text-[var(--dd-ink)]">{turmaAtiva.professor}</div>
              </div>
            </div>
          </div>

          <div>
            <div className="relative mb-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
              <input
                type="text"
                placeholder="Pesquisar aluno..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="dd-input h-10 pl-9 text-sm"
              />
            </div>

            <div className="dd-table-wrap">
              <div className="overflow-x-auto">
                <table className="dd-table w-full text-left text-sm">
                  <thead>
                    <tr>
                      <th className="w-12">Nº</th>
                      <th>Nome</th>
                      <th>Matrícula</th>
                      <th>Soma parcial</th>
                      <th>Faltas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {alunosFiltrados.map((aluno) => (
                      <tr key={aluno.id}>
                        <td className="font-semibold dd-tabular text-[var(--dd-ink-subtle)]">{String(aluno.n).padStart(2, '0')}</td>
                        <td className="cursor-pointer font-semibold text-[var(--dd-primary)] hover:underline">{aluno.nome}</td>
                        <td className="font-mono text-xs uppercase dd-tabular text-[var(--dd-ink-muted)]">{aluno.matricula}</td>
                        <td>
                          <span className={`inline-block min-w-[42px] rounded-full px-2.5 py-0.5 text-center text-xs font-bold text-white dd-tabular ${classeElipseNota(parseFloat(aluno.somaParcial.replace(',', '.')), limitePontosBimestre(targetBimestreNum ?? 1))}`}>
                            {aluno.somaParcial}
                          </span>
                        </td>
                        <td>
                          <span className={`inline-block min-w-[32px] rounded-full border px-2.5 py-0.5 text-center text-xs font-bold dd-tabular ${
                            aluno.faltas > 0
                              ? 'border-[var(--dd-danger)]/30 bg-[var(--dd-danger-soft)] text-[var(--dd-danger)]'
                              : 'border-[var(--dd-primary)]/20 bg-[var(--dd-primary-soft)] text-[var(--dd-primary)]'
                          }`}>
                            {aluno.faltas}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between border-t border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-4 py-2.5 text-xs text-[var(--dd-ink-muted)]">
                <span className="dd-tabular">
                  Exibindo <strong className="text-[var(--dd-ink)]">{alunosFiltrados.length}</strong> {alunosFiltrados.length === 1 ? 'aluno' : 'alunos'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <Modal
        isOpen={isFecharModalOpen}
        onClose={() => !fechando && setIsFecharModalOpen(false)}
        title="Fechar Aparata"
        description={`${periodo} · ${componenteAtivo}`}
        icon={<Lock className="h-5 w-5" />}
        size="sm"
        footer={
          <div className="flex w-full items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setIsFecharModalOpen(false)}
              disabled={fechando}
              className="dd-btn-secondary h-9 px-4 text-xs"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmarFechamento}
              disabled={fechando}
              className="dd-btn-primary h-9 px-4 text-xs"
            >
              {fechando ? 'Fechando...' : 'Confirmar Fechamento'}
            </button>
          </div>
        }
      >
        <p className="text-sm text-[var(--dd-ink-muted)]">
          Tem certeza que deseja fechar a aparata do <strong className="text-[var(--dd-ink)]">{periodo}</strong> ({componenteAtivo})?
          Após o fechamento, não será mais possível lançar novas frequências, conteúdos ou notas para este período até que seja reaberta pela gestão.
        </p>
      </Modal>

      <Modal
        isOpen={isReabrirModalOpen}
        onClose={() => !reabrindo && setIsReabrirModalOpen(false)}
        title="Reabrir Aparata"
        description={`${periodo} · ${turmaAtiva.fase}`}
        icon={<Unlock className="h-5 w-5" />}
        size="md"
        footer={
          <div className="flex w-full items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setIsReabrirModalOpen(false)}
              disabled={reabrindo}
              className="dd-btn-secondary h-9 px-4 text-xs"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmarReabertura}
              disabled={reabrindo}
              className="dd-btn-primary h-9 px-4 text-xs"
            >
              {reabrindo ? 'Reabrindo...' : 'Confirmar Reabertura'}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--dd-ink-muted)]">
            Selecione o escopo da reabertura para permitir novos lançamentos e correções pelo professor:
          </p>

          <div className="space-y-3">
            <label
              className={`flex cursor-pointer flex-col gap-2 rounded-xl border p-3.5 transition-colors ${
                escopoReabertura === 'COMPONENTE'
                  ? 'border-[var(--dd-success)] bg-[var(--dd-success-soft)]'
                  : 'border-[var(--dd-border)] hover:border-[var(--dd-border-strong)]'
              }`}
            >
              <div className="flex items-start gap-3">
                <input
                  type="radio"
                  name="escopo-reabertura"
                  checked={escopoReabertura === 'COMPONENTE'}
                  onChange={() => setEscopoReabertura('COMPONENTE')}
                  className="mt-1 h-4 w-4 text-[var(--dd-success)]"
                />
                <div className="space-y-0.5">
                  <span className="block text-sm font-semibold text-[var(--dd-ink)]">
                    Apenas uma disciplina específica (Recomendado)
                  </span>
                  <span className="block text-xs text-[var(--dd-ink-muted)]">
                    Reabre apenas o diário deste componente curricular para correções pontuais. As demais disciplinas continuam fechadas.
                  </span>
                </div>
              </div>

              {escopoReabertura === 'COMPONENTE' && (
                <div className="ml-7 mt-1">
                  <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">
                    Qual disciplina deseja reabrir?
                  </label>
                  <select
                    value={disciplinaEscolhidaReabrir}
                    onChange={(e) => setDisciplinaEscolhidaReabrir(e.target.value)}
                    className="dd-select h-9 text-sm"
                  >
                    {disciplinasTurma.length > 0 ? (
                      disciplinasTurma.map(d => (
                        <option key={d} value={d}>{d}</option>
                      ))
                    ) : (
                      <option value={componenteAtivo}>{componenteAtivo}</option>
                    )}
                  </select>
                </div>
              )}
            </label>

            <label
              className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors ${
                escopoReabertura === 'TODAS'
                  ? 'border-[var(--dd-primary)] bg-[var(--dd-primary-soft)]'
                  : 'border-[var(--dd-border)] hover:border-[var(--dd-border-strong)]'
              }`}
            >
              <input
                type="radio"
                name="escopo-reabertura"
                checked={escopoReabertura === 'TODAS'}
                onChange={() => setEscopoReabertura('TODAS')}
                className="mt-1 h-4 w-4 text-[var(--dd-primary)]"
              />
              <div className="space-y-0.5">
                <span className="block text-sm font-semibold text-[var(--dd-ink)]">
                  Todas as disciplinas da turma
                </span>
                <span className="block text-xs text-[var(--dd-ink-muted)]">
                  Reabre todos os componentes curriculares desta turma para o {periodo} (ideal após conselho de classe geral).
                </span>
              </div>
            </label>
          </div>
        </div>
      </Modal>

      <div id="printable-aparata" aria-hidden="true" style={{ display: 'none' }}>
        <style dangerouslySetInnerHTML={{ __html: `
          @media print {
            @page { size: A4 portrait; margin: 8mm; }
            html, body { background: white !important; margin: 0 !important; }
            html body .portal-sidebar,
            html body .portal-school-topbar,
            html body .portal-page-location,
            html body .portal-class-trail,
            html body .portal-system-alert,
            html body .portal-bottom-nav,
            html body .portal-workspace-footer,
            html body .portal-drawer-backdrop,
            html body .dd-skip-link,
            html body .no-print { display: none !important; }
            #printable-aparata {
              display: block !important;
              position: static !important;
              width: 100% !important;
              background: white !important;
            }
            #printable-aparata .sheet { break-inside: avoid; page-break-inside: avoid; }
          }
          #printable-aparata { font-family: Arial, sans-serif; color: #111; }
          #printable-aparata .doc-head {
            display: flex; align-items: center; gap: 10px;
            border: 1px solid #111; border-bottom: none; padding: 4px 8px;
          }
          #printable-aparata .escola-logo { width: 52px; height: 52px; object-fit: contain; flex: none; }
          #printable-aparata .doc-title {
            flex: 1; text-align: center; font-size: 13px; font-weight: 700; letter-spacing: 0.4px;
            text-transform: uppercase; padding: 2px 8px;
          }
          #printable-aparata .meta { width: 100%; border-collapse: collapse; table-layout: fixed; }
          #printable-aparata .meta td { border: 1px solid #111; padding: 3px 6px; vertical-align: top; }
          #printable-aparata .label { display: block; font-size: 7px; text-transform: uppercase; color: #444; font-weight: 600; line-height: 1.2; }
          #printable-aparata .value { display: block; font-size: 10px; font-weight: 700; text-transform: uppercase; line-height: 1.25; }
          #printable-aparata .alunos { width: 100%; border-collapse: collapse; table-layout: fixed; margin-top: 6px; }
          #printable-aparata .alunos th, #printable-aparata .alunos td { border: 1px solid #111; padding: 2px 5px; font-size: 9px; line-height: 1.2; }
          #printable-aparata .alunos th { background: #f2f2f2; text-align: left; font-size: 8px; text-transform: uppercase; }
          #printable-aparata .alunos .num { width: 28px; text-align: center; }
          #printable-aparata .alunos .mat { width: 28%; }
          #printable-aparata .alunos .soma, #printable-aparata .alunos .faltas { width: 72px; text-align: center; }
          #printable-aparata .nota-cor, #printable-aparata .falta-cor { font-weight: 700; }
          #printable-aparata .nota-cor { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          #printable-aparata .falta-cor { color: #111; }
          #printable-aparata .legenda { margin-top: 4px; font-size: 8px; display: flex; gap: 12px; }
          #printable-aparata .legenda b { font-weight: 700; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          #printable-aparata .rodape { margin-top: 2px; font-size: 8px; text-align: right; }
        `}} />
        <div className="sheet">
          <div className="doc-head">
            <img
              className="escola-logo"
              src={logoEscola}
              alt={`Logo da ${turmaAtiva.escola}`}
              onError={() => {
                if (logoEscola !== LOGO_PADRAO_SEMED) setLogoEscola(LOGO_PADRAO_SEMED);
              }}
            />
            <div className="doc-title">Aparata — {periodo}</div>
          </div>
          <table className="meta">
            <tbody>
              <tr>
                <td colSpan={3}>
                  <span className="label">Escola</span>
                  <span className="value">{turmaAtiva.escola}</span>
                </td>
                <td>
                  <span className="label">Ano letivo</span>
                  <span className="value">{APP_CONFIG.YEAR}</span>
                </td>
              </tr>
              <tr>
                <td>
                  <span className="label">Professor</span>
                  <span className="value">{turmaAtiva.professor}</span>
                </td>
                <td>
                  <span className="label">Componente</span>
                  <span className="value">{componenteAtivo}</span>
                </td>
                <td>
                  <span className="label">Turno</span>
                  <span className="value">{turmaAtiva.turno}</span>
                </td>
                <td>
                  <span className="label">Fase / Turma</span>
                  <span className="value">{turmaAtiva.fase}</span>
                </td>
              </tr>
              <tr>
                <td>
                  <span className="label">Ensino</span>
                  <span className="value">{turmaAtiva.ensino}</span>
                </td>
                <td>
                  <span className="label">Mês(es)</span>
                  <span className="value">{meses}</span>
                </td>
                <td>
                  <span className="label">Data</span>
                  <span className="value">{dataHoje}</span>
                </td>
                <td>
                  <span className="label">Operação</span>
                  <span className="value">{isAparataFechada ? 'FECHADA' : 'ABERTURA'}</span>
                </td>
              </tr>
              <tr>
                <td>
                  <span className="label">Aulas dadas</span>
                  <span className="value">{aulasDadas}</span>
                </td>
                <td>
                  <span className="label">Avaliações feitas</span>
                  <span className="value">{avsFeitas}</span>
                </td>
                <td colSpan={2}>
                  <span className="label">Alunos</span>
                  <span className="value">{alunosDetalhados.length}</span>
                </td>
              </tr>
            </tbody>
          </table>
          <table className="alunos">
            <thead>
              <tr>
                <th className="num">Nº</th>
                <th>Nome</th>
                <th className="mat">Matrícula</th>
                <th className="soma">Soma parcial</th>
                <th className="faltas">Faltas</th>
              </tr>
            </thead>
            <tbody>
              {alunosDetalhados.map((aluno) => {
                const pontos = parseFloat(aluno.somaParcial.replace(',', '.'));
                const corSoma = corNota(pontos, limitePontosBimestre(targetBimestreNum ?? 1));
                return (
                  <tr key={aluno.id}>
                    <td className="num">{String(aluno.n).padStart(2, '0')}</td>
                    <td>{aluno.nome}</td>
                    <td className="mat">{aluno.matricula}</td>
                    <td className="soma">
                      <span className="nota-cor" style={{ color: corSoma }}>{aluno.somaParcial}</span>
                    </td>
                    <td className="faltas">
                      <span className="falta-cor">{aluno.faltas}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="legenda">
            <span><b style={{ color: '#4361ee' }}>Azul</b> soma na média ou acima</span>
            <span><b style={{ color: '#c2463e' }}>Vermelho</b> soma abaixo da média</span>
          </div>
          <div className="rodape">{alunosDetalhados.length} aluno(s)</div>
        </div>
      </div>
    </div>
  );
}
