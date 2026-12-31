import { ClassWorkspace } from '../components/common/PortalUI';
import React, { useState, useMemo } from 'react';
import { AlertCircle, Pencil } from 'lucide-react';
import { useNavigate, useSearchParams, Link, Navigate } from 'react-router-dom';
import { APP_CONFIG } from '../config/appConfig';
import { useAnoLetivo } from '../contexts/AnoLetivoContext';
import { useTurma, Turma } from '../contexts/TurmaContext';
import { useAuth, type Alocacao } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { useToast } from '../components/common/Toast';
import { getCachedUser, cacheUser, cacheTurmas, getCachedTurmas } from '../services/offlineStorage';
import * as OfflineTurmaService from '../services/turmaServiceOffline';
import type { TurmaRelatorioInfo } from '../services/turmaService';
import SelecionarLotacaoModal from '../components/SelecionarLotacaoModal';
import { ADMIN_ROLES } from '../constants/authConstants';
import { CHAVE_LOTACAO_CONFIRMADA, CHAVE_LOTACAO_QUANTIDADE, marcaLotacao, resolverLotacaoInicial } from '../utils/lotacaoProfessor';
import { obterNomeEnsinoParaEtapa } from '../utils/regrasEnsino';

// FIX #10: Reutilizar Alocacao do AuthContext em vez de definição local duplicada
type EscolaAlocacao = Alocacao;

interface TurmaBD {
  id: string;
  nome: string;
  turno: string;
  ano_letivo?: string | null;
  ensino: string;
  etapa_id?: string | null;
  modalidade_id?: string | null;
  regra_avaliacao_id?: string | null;
  regime_multisseriado?: boolean;
  escola_id: string;
  escolas?: {
    nome: string;
  };
}

interface HorarioLotacao {
  turma_id: string;
  componente: string;
  dia_semana: number;
  tempo_ordem: number;
  tipo_grade?: string | null;
}

const TURMAS_CACHE_TTL_MS = 60_000;
const turmasEscolaTurnoCache = new Map<string, { ts: number; data: TurmaBD[] }>();
const turmasEscolaTurnoInflight = new Map<string, Promise<TurmaBD[]>>();
const horariosLotacaoCache = new Map<string, { ts: number; data: HorarioLotacao[] }>();
const horariosLotacaoInflight = new Map<string, Promise<HorarioLotacao[]>>();
const profAlocsCache = new Map<string, { ts: number; profIds: string[]; disciplinas: string; alocs: EscolaAlocacao[] }>();
const profAlocsInflight = new Map<string, Promise<{ profIds: string[]; disciplinas: string; alocs: EscolaAlocacao[] } | null>>();

export default function Turmas() {
  const { user, definirEscolaDeTrabalho } = useAuth();
  const { anoSelecionado } = useAnoLetivo();
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const { selecionarTurma, turmaAtiva, limparTurmaAtiva } = useTurma();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // Destino lembrado quando o professor veio de uma tela que exigia turma ativa.
  const destinoPosSelecao = searchParams.get('destino') === 'frequencia' ? '/frequencia' : '/diario';

  const handleSelectTurma = (turma: Turma) => {
    selecionarTurma(turma);
    sessionStorage.setItem('turmaAtivaId', turma.id.toString());
    navigate(destinoPosSelecao);
  };
  
  const [alocacoes, setAlocacoes] = useState<EscolaAlocacao[]>([]);
  const [alocacaoAtiva, setAlocacaoAtiva] = useState<EscolaAlocacao | null>(null);
  const [isLotacaoModalOpen, setIsLotacaoModalOpen] = useState(false);
  const [lotacaoObrigatoria, setLotacaoObrigatoria] = useState(false);
  const [turmasBD, setTurmasBD] = useState<TurmaBD[]>([]);
  const [horariosLotacao, setHorariosLotacao] = useState<HorarioLotacao[]>([]);
  const [horariosCarregados, setHorariosCarregados] = useState(false);
  const [professorIds, setProfessorIds] = useState<string[]>([]);
  const [staffTurmas, setStaffTurmas] = useState<TurmaRelatorioInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [professorDisciplinas, setProfessorDisciplinas] = useState<string>('');
  const isMounted = React.useRef(true);
  const userRef = React.useRef(user);

  React.useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  // Refs só podem ser escritas fora do render (regra react-hooks/refs).
  // Este efeito é declarado antes do que consome `userRef` para garantir a ordem.
  React.useEffect(() => {
    userRef.current = user;
  }, [user]);

  const { showSuccess: _showSuccess, showError } = useToast();

  // Extrair o campo antes do useCallback evita que o React Compiler descarte a
  // memoização por divergência entre dependência inferida (turmaAtiva) e declarada.
  const turmaAtivaEscolaId = turmaAtiva?.escola_id;

  const confirmarLotacao = React.useCallback((aloc: EscolaAlocacao, todas: EscolaAlocacao[]) => {
    if (turmaAtivaEscolaId && turmaAtivaEscolaId !== aloc.escola_id) {
      limparTurmaAtiva();
    }
    setAlocacaoAtiva(aloc);
    sessionStorage.setItem('activeEscolaId', aloc.escola_id);
    sessionStorage.setItem('activeTurno', aloc.turno);
    sessionStorage.setItem(CHAVE_LOTACAO_CONFIRMADA, marcaLotacao(aloc.escola_id, aloc.turno));
    sessionStorage.setItem(CHAVE_LOTACAO_QUANTIDADE, String(todas.length));
    definirEscolaDeTrabalho(aloc, todas);
    setLotacaoObrigatoria(false);
    setIsLotacaoModalOpen(false);
  }, [definirEscolaDeTrabalho, limparTurmaAtiva, turmaAtivaEscolaId]);

  const publicarLotacoes = React.useCallback((mappedAlocs: EscolaAlocacao[]) => {
    const escolha = resolverLotacaoInicial(
      mappedAlocs,
      sessionStorage.getItem(CHAVE_LOTACAO_CONFIRMADA),
      sessionStorage.getItem('activeEscolaId'),
      sessionStorage.getItem('activeTurno'),
      Number(sessionStorage.getItem(CHAVE_LOTACAO_QUANTIDADE)) || null,
    );
    setAlocacoes(mappedAlocs);
    if (escolha.ativa) {
      confirmarLotacao(escolha.ativa, mappedAlocs);
      return;
    }
    if (escolha.pedirEscolha) {
      setAlocacaoAtiva(null);
      setLotacaoObrigatoria(true);
      setIsLotacaoModalOpen(true);
    }
  }, [confirmarLotacao]);

  const fetchTurmasBD = React.useCallback(async () => {
    if (!alocacaoAtiva) return;
    let liveResolved = false;
    try {
      // Se offline, busca do cache local
      if (!navigator.onLine) {
        const cachedT = await getCachedTurmas(alocacaoAtiva.escola_id);
        const filteredT = cachedT.filter(t => t.turno === alocacaoAtiva.turno);
        if (isMounted.current) {
          setTurmasBD(filteredT.map(t => ({
            id: t.id,
            nome: t.nome,
            turno: t.turno,
            ensino: t.ensino || '',
            escola_id: t.escola_id || '',
            escolas: { nome: alocacaoAtiva?.escolas?.nome || '' }
          })));
        }
        return;
      }

      // Stale-while-revalidate: hidrata do cache enquanto busca atualização do servidor
      void getCachedTurmas(alocacaoAtiva.escola_id)
        .then(cachedT => {
          if (liveResolved || !isMounted.current) return;
          const filteredT = cachedT.filter(t => t.turno === alocacaoAtiva.turno);
          if (filteredT.length > 0) {
            setTurmasBD(filteredT.map(t => ({
              id: t.id,
              nome: t.nome,
              turno: t.turno,
              ensino: t.ensino || '',
              etapa_id: t.etapa_id ?? null,
              modalidade_id: t.modalidade_id ?? null,
              regra_avaliacao_id: t.regra_avaliacao_id ?? null,
              regime_multisseriado: Boolean(t.regime_multisseriado),
              escola_id: t.escola_id || '',
              escolas: { nome: alocacaoAtiva?.escolas?.nome || '' }
            })));
          }
        })
        .catch(() => {});

      // Se online, faz fetch no Supabase (com deduplicação em andamento e colunas explícitas)
      const uid = userRef.current?.id || '';
      const cacheKey = `${uid}|${alocacaoAtiva.escola_id}|${alocacaoAtiva.turno}|${anoSelecionado}`;
      const mem = turmasEscolaTurnoCache.get(cacheKey);
      const turmasPromise = (mem && Date.now() - mem.ts < TURMAS_CACHE_TTL_MS)
        ? Promise.resolve(mem.data)
        : (() => {
            let inflight = turmasEscolaTurnoInflight.get(cacheKey);
            if (!inflight) {
              inflight = (async () => {
                const { data: rows, error } = await supabase
                  .from('turmas')
                  .select('id, nome, turno, ano_letivo, ensino, etapa_id, modalidade_id, regra_avaliacao_id, regime_multisseriado, escola_id, escolas(nome)')
                  .eq('escola_id', alocacaoAtiva.escola_id)
                  .eq('turno', alocacaoAtiva.turno)
                  .order('nome');
                if (error) throw error;
                const list: TurmaBD[] = (rows || [])
                  .filter((r) => !r.ano_letivo || String(r.ano_letivo) === anoSelecionado)
                  .map((r) => ({
                    ...r,
                    escolas: Array.isArray(r.escolas) ? (r.escolas[0] ?? { nome: '' }) : (r.escolas ?? { nome: '' }),
                  })) as unknown as TurmaBD[];
                turmasEscolaTurnoCache.set(cacheKey, { ts: Date.now(), data: list });
                return list;
              })().finally(() => {
                turmasEscolaTurnoInflight.delete(cacheKey);
              });
              turmasEscolaTurnoInflight.set(cacheKey, inflight);
            }
            return inflight;
          })();

      const horariosPromise: Promise<HorarioLotacao[]> = professorIds.length === 0
        ? Promise.resolve([])
        : (() => {
            const hKey = `${uid}|${alocacaoAtiva.escola_id}|${[...professorIds].sort().join(',')}`;
            const hMem = horariosLotacaoCache.get(hKey);
            if (hMem && Date.now() - hMem.ts < TURMAS_CACHE_TTL_MS) {
              return Promise.resolve(hMem.data);
            }
            let inflight = horariosLotacaoInflight.get(hKey);
            if (!inflight) {
              inflight = (async () => {
                const { data: rows, error } = await supabase
                  .from('professor_horarios')
                  .select('turma_id, componente, dia_semana, tempo_ordem, tipo_grade')
                  .in('professor_id', professorIds)
                  .eq('escola_id', alocacaoAtiva.escola_id);
                if (error) throw error;
                const list = (rows || []) as HorarioLotacao[];
                horariosLotacaoCache.set(hKey, { ts: Date.now(), data: list });
                return list;
              })().finally(() => {
                horariosLotacaoInflight.delete(hKey);
              });
              horariosLotacaoInflight.set(hKey, inflight);
            }
            return inflight;
          })();

      const [data, horarios] = await Promise.all([turmasPromise, horariosPromise]);

      liveResolved = true;
      if (data && isMounted.current) {
        setTurmasBD(data);
        setHorariosLotacao(horarios);
        setHorariosCarregados(true);
        
        // Cachear as turmas localmente em segundo plano
        void cacheTurmas(data.map(t => ({
          id: t.id.toString(),
          nome: t.nome,
          turno: t.turno,
          ensino: t.ensino || '',
          etapa_id: t.etapa_id ?? undefined,
          modalidade_id: t.modalidade_id ?? undefined,
          regra_avaliacao_id: t.regra_avaliacao_id ?? undefined,
          regime_multisseriado: Boolean(t.regime_multisseriado),
          escola_id: t.escola_id
        }))).catch(() => {});
      }
    } catch (err: unknown) {
      if (isMounted.current) {
        console.error('Erro ao carregar turmas:', err);
        // Tenta recuperar do cache local em caso de erro
        try {
          const cachedT = await getCachedTurmas(alocacaoAtiva.escola_id);
          const filteredT = cachedT.filter(t => t.turno === alocacaoAtiva.turno);
          if (filteredT.length > 0) {
            setTurmasBD(filteredT.map(t => ({
              id: t.id,
              nome: t.nome,
              turno: t.turno,
              ensino: t.ensino || '',
              etapa_id: t.etapa_id ?? null,
              modalidade_id: t.modalidade_id ?? null,
              regra_avaliacao_id: t.regra_avaliacao_id ?? null,
              regime_multisseriado: Boolean(t.regime_multisseriado),
              escola_id: t.escola_id || '',
              escolas: { nome: alocacaoAtiva?.escolas?.nome || '' }
            })));
            return;
          }
        } catch (cacheErr) {
          console.error('Erro ao buscar turmas no cache:', cacheErr);
        }
        showError('Não foi possível carregar as turmas.');
      }
    }
  }, [alocacaoAtiva, professorIds, showError, anoSelecionado]);

  const fetchAlocacoes = React.useCallback(async () => {
    void anoSelecionado;
    const user = userRef.current;
    if (!user || !user.email) return;
    
    // Usuários administrativos e secretaria: carregar as turmas da escola (cache imediato + atualização online)
    if (user?.role && ['ADMIN', 'GESTOR', 'SECRETARIO'].includes(user.role)) {
      let liveResolved = false;
      void OfflineTurmaService.getCachedTurmasRelatorio(user)
        .then(cachedList => {
          if (liveResolved || !isMounted.current || cachedList.length === 0) return;
          setStaffTurmas(cachedList);
          setLoading(false);
        })
        .catch(() => {});
      try {
        const turmasList = await OfflineTurmaService.fetchTurmasRelatorio(user);
        liveResolved = true;
        if (isMounted.current) {
          setStaffTurmas(turmasList);
          setLoading(false);
        }
      } catch (err) {
        console.error('Erro ao carregar turmas administrativas:', err);
        if (isMounted.current) setLoading(false);
      }
      return;
    }

    let liveProfResolved = false;
    try {
      const emailLimpo = user.email.trim();
      
      // Se offline, tenta recuperar do cache local do usuário
      if (!navigator.onLine) {
        const cached = await getCachedUser();
        if (cached && cached.id === user.id && cached.alocacoes && cached.alocacoes.length > 0) {
          if (isMounted.current) {
            setProfessorDisciplinas(cached.professorDisciplinas || 'POLIVALENTE');
            publicarLotacoes(cached.alocacoes);
          }
          return;
        }
      } else {
        // Stale-while-revalidate: exibe lotações em cache enquanto atualiza do servidor
        void getCachedUser(user.id)
          .then(cached => {
            if (liveProfResolved || !isMounted.current) return;
            if (cached && cached.id === user.id && cached.alocacoes && cached.alocacoes.length > 0) {
              setProfessorDisciplinas(cached.professorDisciplinas || 'POLIVALENTE');
              publicarLotacoes(cached.alocacoes);
              setLoading(false);
            }
          })
          .catch(() => {});
      }

      const profKey = `${user.id || ''}|${emailLimpo}`;
      const profMem = profAlocsCache.get(profKey);
      let resolvedProf: { profIds: string[]; disciplinas: string; alocs: EscolaAlocacao[] } | null = null;

      if (profMem && Date.now() - profMem.ts < TURMAS_CACHE_TTL_MS) {
        resolvedProf = { profIds: profMem.profIds, disciplinas: profMem.disciplinas, alocs: profMem.alocs };
      } else {
        let inflight = profAlocsInflight.get(profKey);
        if (!inflight) {
          inflight = (async () => {
            let queryProf = supabase
              .from('professores')
              .select('id, disciplinas');

            if (user.id) {
              queryProf = queryProf.or(`usuario_id.eq.${user.id},email.eq.${emailLimpo}`);
            } else {
              queryProf = queryProf.eq('email', emailLimpo);
            }

            const { data: professorDataResult, error: profError } = await queryProf;
            if (profError) throw profError;
            if (!professorDataResult || professorDataResult.length === 0) return null;

            let allDisciplinas: string[] = [];
            professorDataResult.forEach(p => {
              if (p.disciplinas && Array.isArray(p.disciplinas)) {
                allDisciplinas = [...allDisciplinas, ...p.disciplinas];
              }
            });
            allDisciplinas = [...new Set(allDisciplinas)];
            const disciplinasStr = allDisciplinas.length > 0 ? allDisciplinas.join(', ') : 'POLIVALENTE';

            const profIds = professorDataResult.map(p => p.id);
            const { data: alocData, error: alocError } = await supabase
              .from('professor_alocacoes')
              .select('id, escola_id, turno, escolas(nome)')
              .in('professor_id', profIds);

            if (alocError) throw alocError;
            if (!alocData || alocData.length === 0) {
              return { profIds, disciplinas: disciplinasStr, alocs: [] };
            }

            const uniqueAlocs = alocData.filter((v, i, a) =>
              a.findIndex(t => (t.escola_id === v.escola_id && t.turno === v.turno)) === i
            );

            const mappedAlocs: EscolaAlocacao[] = uniqueAlocs.map((item: { id: string; escola_id: string; turno: string; escolas?: { nome: string } | { nome: string }[] }) => {
              const escolaObj = Array.isArray(item.escolas)
                ? item.escolas[0]
                : item.escolas;
              return {
                id: item.id,
                escola_id: item.escola_id,
                turno: item.turno,
                escolas: escolaObj ? { nome: escolaObj.nome } : undefined
              };
            });

            profAlocsCache.set(profKey, { ts: Date.now(), profIds, disciplinas: disciplinasStr, alocs: mappedAlocs });
            return { profIds, disciplinas: disciplinasStr, alocs: mappedAlocs };
          })().finally(() => {
            profAlocsInflight.delete(profKey);
          });
          profAlocsInflight.set(profKey, inflight);
        }
        resolvedProf = await inflight;
      }

      if (resolvedProf && isMounted.current) {
        setProfessorIds(resolvedProf.profIds);
        setProfessorDisciplinas(resolvedProf.disciplinas);
        if (resolvedProf.alocs.length > 0) {
          liveProfResolved = true;
          publicarLotacoes(resolvedProf.alocs);

          void getCachedUser(user.id)
            .then(cached => {
              if (cached && cached.id === user.id) {
                return cacheUser({
                  ...cached,
                  alocacoes: resolvedProf!.alocs,
                  professorDisciplinas: resolvedProf!.disciplinas,
                });
              }
            })
            .catch(() => {});
        } else if (isMounted.current) {
          console.warn("Nenhuma alocacão encontrada para os professores encontrados.");
          showError("Nenhuma alocação (escola/turno) encontrada para seu usuário.");
        }
      } else if (isMounted.current) {
        console.warn("Nenhum professor encontrado com o e-mail:", emailLimpo);
        showError("Cadastro de professor não encontrado para este e-mail.");
      }
    } catch (err: unknown) {
      if (isMounted.current) {
        console.error('Erro ao carregar lotações:', err);
        // Tenta recuperar do cache local do usuário em caso de erro/falha de rede
        try {
          const cached = await getCachedUser();
          if (cached && cached.id === user.id && cached.alocacoes && cached.alocacoes.length > 0) {
            setProfessorDisciplinas(cached.professorDisciplinas || 'POLIVALENTE');
            publicarLotacoes(cached.alocacoes);
            return;
          }
        } catch (cacheErr) {
          console.error('Erro ao buscar alocações no cache:', cacheErr);
        }
        showError('Ocorreu um erro ao carregar suas lotações.');
      }
    } finally {
      if (isMounted.current) {
        setLoading(false);
      }
    }
  }, [showError, publicarLotacoes, anoSelecionado]);

   
  React.useEffect(() => {
    fetchAlocacoes();
  }, [user?.id, fetchAlocacoes]);
   

   
  React.useEffect(() => {
    if (alocacaoAtiva) {
      fetchTurmasBD();
    }
  }, [alocacaoAtiva, fetchTurmasBD]);
   

  const isStaffRole = Boolean(user?.role && ['ADMIN', 'GESTOR', 'SECRETARIO'].includes(user.role));

  const filteredTurmas: Turma[] = useMemo(() => {
    if (isStaffRole && staffTurmas.length > 0) {
      const term = searchTerm.toLowerCase();
      return staffTurmas
        .filter(t =>
          t.nome.toLowerCase().includes(term) ||
          t.componente.toLowerCase().includes(term) ||
          t.turno.toLowerCase().includes(term)
        )
        .map(t => ({
          id: `${t.id}||${t.componente}`,
          ensino: t.ensino,
          fase: t.fase,
          componente: t.componente,
          professor: user?.name || 'Secretaria',
          escola: t.escolaNome,
          escola_id: t.escolaId,
          turno: t.turno,
          metricas: {
            frequencia: 0,
            objetosMinistrados: 0,
            objetosPlanejados: 0,
            avaliacoesCadastradas: 0,
            avaliacoesPrevistas: 0,
            notasLancadas: 0,
            notasPrevistas: 0
          },
          diasDeAula: [1, 2, 3, 4, 5],
          tempos: ['1º TEMPO', '2º TEMPO']
        }));
    }

    const rawFiltered = turmasBD.filter(t => t.nome.toLowerCase().includes(searchTerm.toLowerCase()));
    const exploded: Turma[] = [];

    const resolverDadosTurma = (t: TurmaBD) => {
      // Lógica para identificar Modalidade e Ano para o Currículo (etapa_id explícito com fallback legado)
      const nomeUpper = t.nome.toUpperCase();
      const ensinoExplicito = obterNomeEnsinoParaEtapa(t.etapa_id);
      let ensinoCalculado = ensinoExplicito || "Fundamental Anos Iniciais (1° ao 5° ANO)";
      let faseCalculada = t.nome;

      // Extrair o Ano (ex: "1º Ano" de "1º Ano A")
      const matchAno = t.nome.match(/(\d+)\s*[º°]?\s*Ano/i);
      const numeroAno = matchAno ? parseInt(matchAno[1], 10) : NaN;
      if (matchAno) {
        faseCalculada = `${numeroAno}º Ano`;
      }

      // Quando etapa_id é a etapa genérica "ENSINO_FUNDAMENTAL", distingue Anos Iniciais vs Finais
      // para manter compatibilidade com curriculo_unidades.
      if (t.etapa_id === 'ENSINO_FUNDAMENTAL') {
        ensinoCalculado =
          !Number.isNaN(numeroAno) && numeroAno >= 6
            ? "Fundamental Anos Finais (6° ao 9° ANO)"
            : "Fundamental Anos Iniciais (1° ao 5° ANO)";
      } else if (matchAno && !ensinoExplicito && numeroAno >= 6) {
        ensinoCalculado = "Fundamental Anos Finais (6° ao 9° ANO)";
      } else if (!ensinoExplicito) {
        if (t.modalidade_id === 'EJA' || nomeUpper.includes("EJA")) {
          ensinoCalculado = "EJA (Educação de Jovens e Adultos)";
          faseCalculada = t.nome;
        } else if (nomeUpper.includes("MÉDIO") || nomeUpper.includes("SÉRIE")) {
          ensinoCalculado = "Médio";
          faseCalculada = t.nome;
        } else if (nomeUpper.includes("INFANTIL") || nomeUpper.includes("PRÉ") || nomeUpper.includes("MATERNAL")) {
          ensinoCalculado = "Educação Infantil";
          faseCalculada = t.nome;
        }
      }

      return { ensinoCalculado, faseCalculada };
    };

    // Quando a grade de horários foi carregada, exibe apenas os pares (turma, componente)
    // realmente atribuídos ao professor na escola/turno da lotação ativa.
    if (horariosCarregados) {
      const turmasPorId = new Map(rawFiltered.map(t => [t.id, t]));
      const grupos = new Map<string, { turma: TurmaBD; componente: string; dias: Set<number>; tempos: Set<number> }>();

      horariosLotacao.forEach(h => {
        const turma = turmasPorId.get(h.turma_id);
        if (!turma) return;
        const compBruto = (h.componente || '').trim();
        const componente = (!compBruto || compBruto.toUpperCase() === 'GERAL') ? 'POLIVALENTE' : compBruto;
        const chave = `${turma.id}||${componente.toLowerCase()}`;
        const atual = grupos.get(chave);
        if (atual) {
          if (Number.isFinite(h.dia_semana)) atual.dias.add(h.dia_semana);
          if (Number.isFinite(h.tempo_ordem)) atual.tempos.add(h.tempo_ordem);
        } else {
          grupos.set(chave, {
            turma,
            componente,
            dias: new Set(Number.isFinite(h.dia_semana) ? [h.dia_semana] : []),
            tempos: new Set(Number.isFinite(h.tempo_ordem) ? [h.tempo_ordem] : []),
          });
        }
      });

      const ordenados = [...grupos.values()].sort((a, b) => {
        const cmpTurma = a.turma.nome.localeCompare(b.turma.nome, 'pt-BR');
        if (cmpTurma !== 0) return cmpTurma;
        return a.componente.localeCompare(b.componente, 'pt-BR');
      });

      ordenados.forEach(({ turma: t, componente, dias, tempos }) => {
        const { ensinoCalculado, faseCalculada } = resolverDadosTurma(t);
        const diasOrdenados = [...dias].sort((a, b) => a - b);
        const temposOrdenados = [...tempos].sort((a, b) => a - b).map(n => `${n}º TEMPO`);
        exploded.push({
          id: `${t.id}||${componente}`,
          ensino: ensinoCalculado,
          fase: faseCalculada,
          componente,
          professor: user?.name || '',
          escola: t.escolas?.nome || alocacaoAtiva?.escolas?.nome || 'Escola',
          escola_id: t.escola_id,
          etapa_id: t.etapa_id ?? null,
          modalidade_id: t.modalidade_id ?? null,
          regra_avaliacao_id: t.regra_avaliacao_id ?? null,
          regime_multisseriado: Boolean(t.regime_multisseriado),
          turno: t.turno,
          metricas: {
            frequencia: 0,
            objetosMinistrados: 0,
            objetosPlanejados: 0,
            avaliacoesCadastradas: 0,
            avaliacoesPrevistas: 0,
            notasLancadas: 0,
            notasPrevistas: 0
          },
          diasDeAula: diasOrdenados.length > 0 ? diasOrdenados : [1, 2, 3, 4, 5],
          tempos: temposOrdenados.length > 0 ? temposOrdenados : ['1º TEMPO', '2º TEMPO']
        });
      });

      return exploded;
    }

    // Fallback offline/pré-carregamento (antes de receber a grade de horários)
    const disciplinasList = professorDisciplinas ? professorDisciplinas.split(', ') : ['POLIVALENTE'];
    rawFiltered.forEach(t => {
      const { ensinoCalculado, faseCalculada } = resolverDadosTurma(t);
      disciplinasList.forEach(disc => {
        exploded.push({
          id: `${t.id}||${disc}`,
          ensino: ensinoCalculado,
          fase: faseCalculada,
          componente: disc,
          professor: user?.name || '',
          escola: t.escolas?.nome || alocacaoAtiva?.escolas?.nome || 'Escola',
          escola_id: t.escola_id, // FIX #3: necessário para validação IDOR sem sessionStorage
          etapa_id: t.etapa_id ?? null,
          modalidade_id: t.modalidade_id ?? null,
          regra_avaliacao_id: t.regra_avaliacao_id ?? null,
          regime_multisseriado: Boolean(t.regime_multisseriado),
          turno: t.turno,
          metricas: {
            frequencia: 0,
            objetosMinistrados: 0,
            objetosPlanejados: 0,
            avaliacoesCadastradas: 0,
            avaliacoesPrevistas: 0,
            notasLancadas: 0,
            notasPrevistas: 0
          },
          diasDeAula: [1, 2, 3, 4, 5],
          tempos: ['1º TEMPO', '2º TEMPO']
        });
      });
    });

    return exploded;
  }, [turmasBD, horariosLotacao, horariosCarregados, searchTerm, professorDisciplinas, user?.name, alocacaoAtiva, isStaffRole, staffTurmas]);

  // Perfis administrativos (ADMIN, GESTOR, SECRETARIO) não têm rotina docente; seu destino padrão é Gestão Escolar
  if (user?.role && ADMIN_ROLES.includes(user.role)) {
    return <Navigate to="/administracao" replace />;
  }

  // Usuários administrativos sem turmas ou lotações
  const isAdminSemTurmas = isStaffRole && staffTurmas.length === 0 && alocacoes.length === 0;

  if (loading) {
    return (
      <div className="portal-page space-y-6" role="status" aria-label="Carregando turmas">
        <div className="space-y-2">
          <div className="h-8 w-52 dd-skeleton" />
          <div className="h-4 w-80 dd-skeleton" />
        </div>
        <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
          <div className="h-44 dd-skeleton rounded-2xl" />
          <div className="h-44 dd-skeleton rounded-2xl" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="h-36 dd-skeleton rounded-2xl" />
          <div className="h-36 dd-skeleton rounded-2xl" />
          <div className="h-36 dd-skeleton rounded-2xl" />
        </div>
      </div>
    );
  }

  // Tela especial para administradores sem lotação de professor
  if (isAdminSemTurmas) {
    return (
      <div className="portal-page min-h-[65vh] flex items-center justify-center">
        <div className="dd-card p-8 sm:p-10 max-w-md w-full text-center shadow-[var(--dd-shadow-md)]">
          <div className="w-14 h-14 bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] rounded-2xl flex items-center justify-center mx-auto mb-5">
            <AlertCircle className="w-7 h-7" />
          </div>
          <h2 className="text-xl font-bold text-[var(--dd-ink)] mb-2">Acesso Administrativo</h2>
          <p className="text-[var(--dd-ink-muted)] text-sm mb-6 leading-relaxed">
            Sua conta possui perfil <strong className="text-[var(--dd-ink)]">{user?.role}</strong>. Nenhuma turma foi encontrada para a escola vinculada.
            Acesse o painel administrativo para gerenciar o sistema.
          </p>
          <Link
            to="/administracao"
            className="portal-button w-full"
          >
            Ir para Administração
          </Link>
        </div>
      </div>
    );
  }

  return (<>
      <ClassWorkspace key={user?.id || 'default'} name={user?.name || 'professor'} year={APP_CONFIG.YEAR}
        school={alocacaoAtiva?.escolas?.nome || staffTurmas[0]?.escolaNome || 'Sua escola'}
        classes={filteredTurmas} activeClass={turmaAtiva} preferenceKey={user?.id || 'default'} search={searchTerm} onSearch={setSearchTerm} view={viewMode} onView={setViewMode} onOpen={handleSelectTurma}
        schoolAction={alocacoes.length > 1 ? <button className="portal-button secondary" onClick={()=>{ setLotacaoObrigatoria(false); setIsLotacaoModalOpen(true); }}><Pencil size={16}/> Trocar lotação</button> : undefined}/>
      <SelecionarLotacaoModal
        isOpen={isLotacaoModalOpen}
        obrigatoria={lotacaoObrigatoria}
        onClose={() => { if (!lotacaoObrigatoria) setIsLotacaoModalOpen(false); }}
        alocacoes={alocacoes}
        alocacaoAtiva={alocacaoAtiva}
        onSelect={(aloc) => confirmarLotacao(aloc, alocacoes)}
      />
    </>
  );
}
