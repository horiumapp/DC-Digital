import { PortalBrand } from '../components/common/PortalUI';
import ThemeToggle from '../components/common/ThemeToggle';
import { readAllRows } from '../services/pagination';
import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { Apple, Atom, Backpack, BookOpen, Bus, Calculator, Clock, FlaskConical, Globe, GraduationCap, Grid3x3, Heart, Home, Lightbulb, Loader2, LogOut, Microscope, Music, Newspaper, Palette, Pencil, Ruler, Shapes, Shield, Star, User, type LucideIcon } from 'lucide-react';
import { APP_CONFIG } from '../config/appConfig';
import { formatMatriculaCpf } from '../utils/formatters';
import { retratoPorSexo } from '../utils/retratoAluno';
import { calcularFrequenciaLdb, classificarEtapaFrequencia } from '../utils/regraFrequenciaLdb';

import BoletimTab from '../components/portal/BoletimTab';
import HorarioTab from '../components/portal/HorarioTab';
import HistoricoTab from '../components/portal/HistoricoTab';
import DiarioTab, { type DiarioAba } from '../components/portal/DiarioTab';
import DeclaracaoTab from '../components/portal/DeclaracaoTab';
import CadastroTab from '../components/portal/CadastroTab';
import { getEscolaLogo } from '../utils/escolaUtils';

interface AlunoData {
  id: string;
  nome: string;
  escola_nome: string;
  escola_inep: string;
  escola_diretor: string;
  escola_secretario?: string;
  escola_endereco: string;
  turma_nome: string;
  turma_turno: string;
  turma_ano: string;
  matricula: string;
  data_nascimento: string;
  nome_responsavel: string;
  telefone: string;
  endereco: string;
  sexo: string;
  numero_aluno: number;
  ensino_modalidade: string;
  escola_logo_url?: string;
}

interface NotaItem {
  disciplina: string;
  tipo: string;
  valor: number;
  valor_maximo: number;
  bimestre: string;
}

interface FrequenciaItem {
  data: string;
  disciplina: string;
  status: string;
  participacao: string;
}

type SecaoAluno = 'inicio' | 'horario' | 'boletim' | 'historico' | 'diario' | 'atividades' | 'declaracao' | 'cadastro' | 'notas' | 'frequencia';

const SECOES_ALUNO: { id: SecaoAluno; label: string; icon: LucideIcon }[] = [
  { id: 'inicio', label: 'Início', icon: Home },
  { id: 'horario', label: 'Horário', icon: Clock },
  { id: 'boletim', label: 'Boletim', icon: Grid3x3 },
  { id: 'historico', label: 'Histórico', icon: BookOpen },
  { id: 'diario', label: 'Diário digital', icon: BookOpen },
  { id: 'atividades', label: 'Atividades da turma', icon: BookOpen },
  { id: 'declaracao', label: 'Declaração', icon: Newspaper },
];

const SECOES_SEM_FUNCAO = new Set<SecaoAluno>(['atividades']);

const DIARIO_ITENS: { id: DiarioAba; label: string }[] = [
  { id: 'conteudo', label: 'Conteúdo' },
  { id: 'avaliacao', label: 'Avaliação' },
  { id: 'frequencia', label: 'Frequência' },
];

const MOTIVOS_ALUNO: { Icon: LucideIcon; top: string; left: string; rot: number; size: number }[] = [
  { Icon: BookOpen, top: '7%', left: '4%', rot: -16, size: 54 },
  { Icon: Pencil, top: '22%', left: '14%', rot: 24, size: 42 },
  { Icon: Globe, top: '16%', left: '16%', rot: -8, size: 46 },
  { Icon: Calculator, top: '34%', left: '40%', rot: 12, size: 40 },
  { Icon: FlaskConical, top: '40%', left: '70%', rot: -20, size: 46 },
  { Icon: Ruler, top: '18%', left: '84%', rot: 32, size: 44 },
  { Icon: Atom, top: '12%', left: '93%', rot: -10, size: 46 },
  { Icon: Music, top: '30%', left: '88%', rot: 18, size: 40 },
  { Icon: GraduationCap, top: '46%', left: '6%', rot: -12, size: 52 },
  { Icon: Apple, top: '58%', left: '18%', rot: 14, size: 38 },
  { Icon: Palette, top: '70%', left: '8%', rot: -22, size: 44 },
  { Icon: Lightbulb, top: '78%', left: '24%', rot: 8, size: 42 },
  { Icon: Microscope, top: '48%', left: '84%', rot: -14, size: 48 },
  { Icon: Bus, top: '64%', left: '90%', rot: 10, size: 46 },
  { Icon: Backpack, top: '80%', left: '78%', rot: -8, size: 44 },
  { Icon: Clock, top: '84%', left: '58%', rot: 16, size: 40 },
  { Icon: Shapes, top: '72%', left: '46%', rot: -18, size: 42 },
  { Icon: Heart, top: '86%', left: '38%', rot: 12, size: 36 },
  { Icon: Star, top: '62%', left: '30%', rot: -20, size: 34 },
  { Icon: BookOpen, top: '50%', left: '52%', rot: 20, size: 46 },
];

function AlunoMotifs() {
  return (
    <div className="aluno-motifs" aria-hidden="true">
      {MOTIVOS_ALUNO.map((item, index) => (
        <item.Icon
          key={index}
          strokeWidth={1.25}
          style={{ top: item.top, left: item.left, width: item.size, height: item.size, transform: `rotate(${item.rot}deg)` }}
        />
      ))}
    </div>
  );
}

export default function PortalAluno() {
  const { user, logout } = useAuth();
  const [alunoData, setAlunoData] = useState<AlunoData | null>(null);
  const [notas, setNotas] = useState<NotaItem[]>([]);
  const [frequencias, setFrequencias] = useState<FrequenciaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [secao, setSecao] = useState<SecaoAluno>('inicio');
  const [diarioAba, setDiarioAba] = useState<DiarioAba>('conteudo');
  const [menuDiarioAberto, setMenuDiarioAberto] = useState(false);
  const [menuContaAberto, setMenuContaAberto] = useState(false);
  const contaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (user?.id) {
       
      fetchAlunoData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    if (!menuDiarioAberto) return;
    const fechar = () => setMenuDiarioAberto(false);
    // Depois do clique que abre, para não fechar no mesmo evento.
    const timer = window.setTimeout(() => {
      window.addEventListener('click', fechar);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('click', fechar);
    };
  }, [menuDiarioAberto]);

  useEffect(() => {
    if (!menuContaAberto) return;
    const onPointer = (event: MouseEvent) => {
      if (contaRef.current && !contaRef.current.contains(event.target as Node)) {
        setMenuContaAberto(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuContaAberto(false);
    };
    const timer = window.setTimeout(() => {
      window.addEventListener('mousedown', onPointer);
      window.addEventListener('keydown', onKey);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuContaAberto]);

  const abrirDiario = (aba: DiarioAba) => {
    setDiarioAba(aba);
    setSecao('diario');
    setMenuDiarioAberto(false);
    setMenuContaAberto(false);
  };

  const abrirCadastro = () => {
    setMenuDiarioAberto(false);
    setMenuContaAberto(false);
    setSecao('cadastro');
  };

  async function fetchAlunoData() {
    if (!alunoData) setLoading(true);
    
    const { data: sessao, error: sessaoError } = await supabase.rpc('aluno_da_sessao');
    const proprio = (Array.isArray(sessao) ? sessao[0] : sessao) as { id: string; cpf: string | null } | undefined;

    if (sessaoError || !proprio?.id) {
      setLoading(false);
      return;
    }

    const { data: alunos, error: alunoError } = await supabase
      .from('alunos')
      .select('id, nome, data_nascimento, sexo, nome_responsavel, telefone, endereco, turma_id, escola_id, status, matricula, escolas(id, nome, logo_url, inep, diretor, distrito, secretario), turmas(id, nome, turno, ensino, escola_id, ano_letivo)')
      .eq('id', proprio.id)
      .limit(1);

    if (alunoError || !alunos || alunos.length === 0) {
      setLoading(false);
      return;
    }

    const alunoEncontrado = { ...alunos[0], cpf: proprio.cpf || '' };

    const escolaData = (Array.isArray(alunoEncontrado.escolas) ? alunoEncontrado.escolas[0] : alunoEncontrado.escolas) as { id?: string; nome?: string; logo_url?: string; inep?: string; diretor?: string; distrito?: string; secretario?: string } | null;
    const turmaData = (Array.isArray(alunoEncontrado.turmas) ? alunoEncontrado.turmas[0] : alunoEncontrado.turmas) as { nome?: string; turno?: string; escola_id?: string; ensino?: string; ano_letivo?: string | number } | null;

    // Buscar número de chamada do aluno via RPC segura no banco (sem violar RLS dos colegas)
    let numeroAluno = 1;
    try {
      const { data: numChamada } = await supabase.rpc('get_aluno_numero_chamada', {
        p_aluno_id: alunoEncontrado.id,
      });
      if (typeof numChamada === 'number' && numChamada > 0) {
        numeroAluno = numChamada;
      }
    } catch {
      numeroAluno = 1;
    }

    // Determinar Modalidade de Ensino pelo campo ensino da tabela turmas
    const modalidade = turmaData?.ensino || 'ENSINO FUNDAMENTAL I (EF1) 1º AO 5º ANO';

    // Helper para verificar se um nome é válido (não é vazio nem placeholder como 'Não localizado', 'Não informado', etc.)
    const isNomeValido = (nome?: string | null): boolean => {
      if (!nome) return false;
      const clean = nome.trim().toLowerCase();
      if (!clean) return false;
      const placeholders = [
        'não localizado',
        'nao localizado',
        'não informado',
        'nao informado',
        'não cadastrado',
        'nao cadastrado',
        'n/d',
        'nd',
        '---',
        '--',
        '-',
        'null',
        'undefined',
        'diretor n/d',
        'secretario n/d',
        'secretário n/d'
      ];
      return !placeholders.includes(clean);
    };

    const escolaId = alunoEncontrado.escola_id || escolaData?.id;

    // Buscar Secretário(a) e Gestor(a) alocados na escola de forma segura e resiliente
    let secretarioNome = '';
    let diretorNome = '';

    if (escolaId) {
      // 1. Prioridade máxima: Buscar diretamente os usuários alocados na escola (GESTOR e SECRETARIO)
      try {
        const { data: equipeUsers } = await supabase
          .from('usuarios')
          .select('nome_completo, cargo')
          .eq('escola_id', escolaId)
          .in('cargo', ['GESTOR', 'SECRETARIO'])
          .order('criado_em', { ascending: true });

        if (equipeUsers && equipeUsers.length > 0) {
          const gestorUser = equipeUsers.find(u => u.cargo === 'GESTOR');
          if (gestorUser?.nome_completo && isNomeValido(gestorUser.nome_completo)) {
            diretorNome = gestorUser.nome_completo.trim();
          }

          const secUser = equipeUsers.find(u => u.cargo === 'SECRETARIO');
          if (secUser?.nome_completo && isNomeValido(secUser.nome_completo)) {
            secretarioNome = secUser.nome_completo.trim();
          }
        }
      } catch (err) {
        console.warn('Erro ao consultar usuarios da equipe escolar:', err);
      }

      // 2. Se algum ainda não foi encontrado, tentar via RPCs seguras (SECURITY DEFINER)
      if (!secretarioNome || !diretorNome) {
        try {
          const [secRpc, dirRpc] = await Promise.all([
            !secretarioNome ? supabase.rpc('get_secretario_escola', { p_escola_id: escolaId }) : Promise.resolve({ data: null, error: null }),
            !diretorNome ? supabase.rpc('get_diretor_escola', { p_escola_id: escolaId }) : Promise.resolve({ data: null, error: null }),
          ]);

          if (!secretarioNome && secRpc.data && typeof secRpc.data === 'string' && isNomeValido(secRpc.data)) {
            secretarioNome = secRpc.data.trim();
          }
          if (!diretorNome && dirRpc.data && typeof dirRpc.data === 'string' && isNomeValido(dirRpc.data)) {
            diretorNome = dirRpc.data.trim();
          }
        } catch {
          // Fallback silencioso
        }
      }
    }

    // 3. Fallback: campos textuais da tabela escolas (apenas se válidos e NÃO forem placeholders)
    if (!diretorNome && isNomeValido(escolaData?.diretor)) {
      diretorNome = escolaData!.diretor!.trim();
    }
    if (!secretarioNome && isNomeValido(escolaData?.secretario)) {
      secretarioNome = escolaData!.secretario!.trim();
    }

    setAlunoData({
      id: alunoEncontrado.id,
      nome: alunoEncontrado.nome,
      escola_nome: escolaData?.nome || 'N/D',
      escola_inep: escolaData?.inep || '---',
      escola_diretor: diretorNome,
      escola_secretario: secretarioNome,
      escola_endereco: escolaData?.distrito || '---',
      turma_nome: turmaData?.nome || 'Sem turma',
      turma_turno: turmaData?.turno || '',
      turma_ano: String(turmaData?.ano_letivo || APP_CONFIG.YEAR),
      matricula: formatMatriculaCpf(alunoEncontrado.cpf),
      data_nascimento: alunoEncontrado.data_nascimento || '---',
      nome_responsavel: alunoEncontrado.nome_responsavel || '---',
      telefone: alunoEncontrado.telefone || '',
      endereco: alunoEncontrado.endereco || '---',
      sexo: alunoEncontrado.sexo || '---',
      numero_aluno: numeroAluno,
      ensino_modalidade: modalidade,
      escola_logo_url: getEscolaLogo({
        logo_url: escolaData?.logo_url,
        nome: escolaData?.nome,
      }),
    });

    // Buscar notas do aluno
    const { data: notasData } = await readAllRows(supabase
      .from('notas')
      .select('valor, avaliacao_id, avaliacoes(tipo, disciplina, bimestre, valor_maximo)')
      .eq('aluno_id', alunoEncontrado.id).order('id'));

    if (notasData) {
      interface NotaRowSelect {
        valor: number;
        avaliacoes?: { tipo?: string; disciplina?: string; bimestre?: string; valor_maximo?: number };
      }
      setNotas(notasData.map((n: unknown) => {
        const item = n as NotaRowSelect;
        return {
          disciplina: item.avaliacoes?.disciplina || 'N/D',
          tipo: item.avaliacoes?.tipo || 'N/D',
          valor: item.valor,
          valor_maximo: item.avaliacoes?.valor_maximo || 10,
          bimestre: item.avaliacoes?.bimestre || '1º',
        };
      }));
    }

    // Buscar frequências do aluno (histórico completo para cálculo preciso de faltas no boletim)
    const { data: freqData } = await readAllRows(supabase
      .from('frequencias')
      .select('data, disciplina, status, participacao')
      .eq('aluno_id', alunoEncontrado.id)
      .order('data', { ascending: false }).order('id'));

    if (freqData) {
      setFrequencias(freqData);
    }

    setLoading(false);
  }

  // Cada registro é um tempo de aula. O percentual acompanha a carga já realizada e não declara reprovação.
  const avaliacaoFrequencia = calcularFrequenciaLdb({
    etapa: classificarEtapaFrequencia(alunoData?.ensino_modalidade, alunoData?.turma_nome),
    momento: 'acompanhamento',
    registros: frequencias.map(f => ({ cargaHoraria: 1, status: f.status })),
  });
  const totalAulas = avaliacaoFrequencia.cargaLetivaTotal;
  const presencas = avaliacaoFrequencia.cargaFrequentada - avaliacaoFrequencia.cargaAbonadaPelaEscola;
  const faltas = avaliacaoFrequencia.cargaFaltas - avaliacaoFrequencia.cargaJustificadaNaoAbonada;
  const faltasJustificadas = avaliacaoFrequencia.cargaJustificadaNaoAbonada;
  const frequenciaEmAlerta = Boolean(avaliacaoFrequencia.alerta);

  const retrato = retratoPorSexo(alunoData?.sexo);

  const nomeExibicao = alunoData?.nome || user?.name || 'estudante';
  const primeiroNome = nomeExibicao.trim().split(/\s+/)[0] || 'estudante';
  const dataHoje = new Date().toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
  });

  if (loading) {
    return (
      <div className="aluno-shell">
        <div className="aluno-stage aluno-stage-loading">
          <Loader2 className="w-8 h-8 text-[var(--dd-primary)] animate-spin" />
        </div>
      </div>
    );
  }

  return (
    <div className="aluno-shell">
      <header className="aluno-top">
        <PortalBrand />
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <div className="aluno-account" ref={contaRef}>
          <button
            type="button"
            className="aluno-account-trigger"
            aria-expanded={menuContaAberto}
            aria-haspopup="menu"
            aria-label="Abrir menu da conta"
            onClick={() => {
              setMenuDiarioAberto(false);
              setMenuContaAberto(aberto => !aberto);
            }}
          >
            <div className="aluno-account-copy">
              <span>Ano {alunoData?.turma_ano || APP_CONFIG.YEAR}</span>
              <strong>{nomeExibicao}</strong>
            </div>
            {retrato ? (
              <img className="aluno-avatar" src={retrato} alt="" />
            ) : (
              <span className="aluno-avatar" aria-hidden="true">{nomeExibicao.slice(0, 1)}</span>
            )}
          </button>
          {menuContaAberto && (
            <div className="aluno-account-menu" role="menu" aria-label="Conta do aluno">
              {retrato ? (
                <img className="aluno-account-menu-avatar" src={retrato} alt="" />
              ) : (
                <span className="aluno-account-menu-avatar" aria-hidden="true">{nomeExibicao.slice(0, 1)}</span>
              )}
              <p className="aluno-account-menu-email">{user?.email || '—'}</p>
              <div className="aluno-account-menu-actions">
                <button type="button" role="menuitem" onClick={abrirCadastro}>
                  Meu cadastro
                </button>
                <Link
                  to="/minha-privacidade"
                  role="menuitem"
                  onClick={() => setMenuContaAberto(false)}
                >
                  <Shield size={14} aria-hidden="true" />
                  Privacidade
                </Link>
              </div>
              <div className="aluno-account-menu-foot">
                <button type="button" className="aluno-account-sair" onClick={logout}>
                  <LogOut size={14} aria-hidden="true" />
                  Sair
                </button>
              </div>
            </div>
          )}
          </div>
        </div>
      </header>
      <div className="aluno-accent" />

      <div className="aluno-stage">
        <AlunoMotifs />
        <nav className={`aluno-nav no-print${menuDiarioAberto ? ' is-menu-open' : ''}`} aria-label="Seções do portal do aluno">
          {SECOES_ALUNO.map(item => (
            item.id === 'diario' ? (
              <div key={item.id} className={`aluno-nav-item has-menu${menuDiarioAberto || secao === 'diario' ? ' is-active' : ''}`}>
                <button
                  type="button"
                  aria-current={secao === 'diario' ? 'page' : undefined}
                  aria-expanded={menuDiarioAberto}
                  aria-haspopup="menu"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setMenuContaAberto(false);
                    setMenuDiarioAberto(aberto => !aberto);
                  }}
                >
                  <span className="aluno-nav-icon"><item.icon strokeWidth={1.35} /></span>
                  <span className="aluno-nav-label">{item.label}</span>
                </button>
                {menuDiarioAberto && (
                  <div className="aluno-nav-menu" role="menu" aria-label="Diário digital" onClick={e => e.stopPropagation()}>
                    {DIARIO_ITENS.map(sub => (
                      <button
                        key={sub.id}
                        type="button"
                        role="menuitem"
                        className={secao === 'diario' && diarioAba === sub.id ? 'is-current' : undefined}
                        onClick={() => abrirDiario(sub.id)}
                      >
                        {sub.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <button
                key={item.id}
                type="button"
                aria-current={secao === item.id ? 'page' : undefined}
                onClick={() => {
                  setMenuDiarioAberto(false);
                  setMenuContaAberto(false);
                  setSecao(item.id);
                }}
              >
                <span className="aluno-nav-icon"><item.icon strokeWidth={1.35} /></span>
                <span className="aluno-nav-label">{item.label}</span>
              </button>
            )
          ))}
        </nav>

        {secao === 'inicio' && (
          <section className="aluno-card is-home" aria-label="Início">
            <p className="aluno-home-date">{dataHoje}</p>
            <h1>Olá, {primeiroNome}</h1>
            {!alunoData && (
              <p className="aluno-card-note">
                Não foi possível localizar seus dados acadêmicos. Contate a secretaria da sua escola.
              </p>
            )}
            {alunoData && (
              <dl className="aluno-home-resumo" aria-label="Dados da matrícula">
                <div>
                  <dt>Escola</dt>
                  <dd>{alunoData.escola_nome}</dd>
                </div>
                <div>
                  <dt>Turma</dt>
                  <dd>{alunoData.turma_nome}{alunoData.turma_turno ? ` · ${alunoData.turma_turno}` : ''}</dd>
                </div>
                <div>
                  <dt>Ano letivo</dt>
                  <dd>{alunoData.turma_ano}</dd>
                </div>
                <div>
                  <dt>Matrícula</dt>
                  <dd>{formatMatriculaCpf(alunoData.matricula) || alunoData.matricula || '—'}</dd>
                </div>
              </dl>
            )}
          </section>
        )}

        {secao !== 'inicio' && (
          <section className="aluno-card is-panel">
            {!alunoData && !SECOES_SEM_FUNCAO.has(secao) && (
              <div className="dd-card p-12 text-center">
                <User className="w-12 h-12 text-[var(--dd-ink-muted)] opacity-40 mx-auto mb-4" />
                <h2 className="text-lg font-bold text-[var(--dd-ink)] mb-2">Dados não encontrados</h2>
                <p className="text-sm text-[var(--dd-ink-muted)]">Não foi possível localizar seus dados acadêmicos. Contate a secretaria da sua escola.</p>
              </div>
            )}
            {alunoData && (secao === 'diario' || secao === 'notas' || secao === 'frequencia') && (
              <DiarioTab
                aba={secao === 'frequencia' ? 'frequencia' : secao === 'notas' ? 'avaliacao' : diarioAba}
                notas={notas}
                frequencias={frequencias}
                avaliacaoFrequencia={avaliacaoFrequencia}
                frequenciaEmAlerta={frequenciaEmAlerta}
                totalAulas={totalAulas}
                presencas={presencas}
                faltas={faltas}
                faltasJustificadas={faltasJustificadas}
              />
            )}

            {alunoData && secao === 'horario' && (
              <HorarioTab
                aluno={{
                  nome: alunoData.nome,
                  matricula: alunoData.matricula,
                  numero_aluno: alunoData.numero_aluno,
                  escola_nome: alunoData.escola_nome,
                  escola_inep: alunoData.escola_inep,
                  escola_endereco: alunoData.escola_endereco,
                  escola_diretor: alunoData.escola_diretor,
                  escola_secretario: alunoData.escola_secretario,
                  escola_logo_url: alunoData.escola_logo_url,
                  turma_nome: alunoData.turma_nome,
                  turma_turno: alunoData.turma_turno,
                  turma_ano: alunoData.turma_ano,
                  ensino_modalidade: alunoData.ensino_modalidade,
                }}
              />
            )}
            {alunoData && secao === 'historico' && (
              <HistoricoTab
                aluno={{
                  nome: alunoData.nome,
                  matricula: alunoData.matricula,
                  numero_aluno: alunoData.numero_aluno,
                  escola_nome: alunoData.escola_nome,
                  escola_inep: alunoData.escola_inep,
                  escola_endereco: alunoData.escola_endereco,
                  escola_diretor: alunoData.escola_diretor,
                  escola_secretario: alunoData.escola_secretario,
                  escola_logo_url: alunoData.escola_logo_url,
                  turma_nome: alunoData.turma_nome,
                  turma_turno: alunoData.turma_turno,
                  turma_ano: alunoData.turma_ano,
                  ensino_modalidade: alunoData.ensino_modalidade,
                }}
              />
            )}
            {alunoData && secao === 'boletim' && (
              <BoletimTab
                alunoData={alunoData}
                notas={notas}
                frequencias={frequencias}
              />
            )}
            {alunoData && secao === 'declaracao' && (
              <DeclaracaoTab
                aluno={{
                  nome: alunoData.nome,
                  matricula: alunoData.matricula,
                  numero_aluno: alunoData.numero_aluno,
                  data_nascimento: alunoData.data_nascimento,
                  nome_responsavel: alunoData.nome_responsavel,
                  escola_nome: alunoData.escola_nome,
                  escola_inep: alunoData.escola_inep,
                  escola_endereco: alunoData.escola_endereco,
                  escola_diretor: alunoData.escola_diretor,
                  escola_secretario: alunoData.escola_secretario,
                  escola_logo_url: alunoData.escola_logo_url,
                  turma_nome: alunoData.turma_nome,
                  turma_turno: alunoData.turma_turno,
                  turma_ano: alunoData.turma_ano,
                  ensino_modalidade: alunoData.ensino_modalidade,
                }}
                avaliacaoFrequencia={avaliacaoFrequencia}
                totalAulas={totalAulas}
                faltas={faltas}
                faltasJustificadas={faltasJustificadas}
              />
            )}
            {alunoData && secao === 'cadastro' && (
              <CadastroTab
                aluno={{
                  nome: alunoData.nome,
                  matricula: alunoData.matricula,
                  data_nascimento: alunoData.data_nascimento,
                  sexo: alunoData.sexo,
                  nome_responsavel: alunoData.nome_responsavel,
                  telefone: alunoData.telefone,
                  endereco: alunoData.endereco,
                  escola_nome: alunoData.escola_nome,
                  turma_nome: alunoData.turma_nome,
                  turma_turno: alunoData.turma_turno,
                  turma_ano: alunoData.turma_ano,
                  ensino_modalidade: alunoData.ensino_modalidade,
                  numero_aluno: alunoData.numero_aluno,
                }}
              />
            )}
            {SECOES_SEM_FUNCAO.has(secao) && (
              <div className="aluno-soon">
                <h2>{SECOES_ALUNO.find(item => item.id === secao)?.label}</h2>
                <p>Esta área ainda não está disponível.</p>
              </div>
            )}
          </section>
        )}
      </div>

      <footer className="aluno-foot">
        <div className="aluno-foot-school">
          {alunoData?.escola_logo_url && <img src={alunoData.escola_logo_url} alt="" />}
          <strong>{alunoData?.escola_nome || 'DC Digital'}</strong>
        </div>
        <div className="aluno-foot-links">
          <p>© {APP_CONFIG.YEAR} Diário Digital. Todos os direitos reservados.</p>
          <div>
            <Link to="/politica-de-privacidade">Política de Privacidade</Link>
            <Link to="/termos-de-uso">Termos de Uso</Link>
            <Link to="/solicitacao-lgpd">Solicitação LGPD</Link>
          </div>
        </div>
        <span className="aluno-foot-version">V {APP_CONFIG.VERSION}</span>
      </footer>
    </div>
  );
}
