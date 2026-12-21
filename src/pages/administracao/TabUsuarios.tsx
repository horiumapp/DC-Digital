import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../lib/supabase';
import {
  Search,
  Shield,
  User,
  GraduationCap,
  Briefcase,
  Key,
  Users,
  Building2,
  Mail,
  Plus,
  Landmark,
  ChevronRight,
  ArrowLeft,
  Network,
  KeyRound,
  Copy,
  Check,
} from 'lucide-react';
import { useToast } from '../../components/common/Toast';
import CampoSenha from '../../components/CampoSenha';
import { readAllRows } from '../../services/pagination';
import { getEscolaLogo } from '../../utils/escolaUtils';
import { gerarSenhaTemporaria } from '../../utils/senhaTemporaria';
import { EmptyPanel, Modal, Skeleton, StatusBadge, TableSkeleton, type Tone } from '../../components/ui/UIPrimitives';

interface UsuarioRow {
  id: string;
  nome_completo?: string;
  email?: string;
  cargo: string;
  escola_id?: string;
  rede_id?: string | null;
  criado_em: string;
}

interface EscolaRow {
  id: string;
  nome: string;
  logo_url?: string;
}

/** Seleção: null = grade de escolas; 'GERAL' = sem vínculo; string = id da escola */
type SelecaoUsuarios = null | 'GERAL' | string;

function isUsuarioSemEscola(u: UsuarioRow) {
  return !u.escola_id || u.cargo === 'GESTOR_SEMEC' || u.cargo === 'ADMIN';
}

export default function TabUsuarios({ redeId }: { redeId?: string } = {}) {
  const { user } = useAuth();
  const { showError, showSuccess } = useToast();
  const [cadastroAberto, setCadastroAberto] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [formSemec, setFormSemec] = useState({ nome: '', email: '', senha: '' });
  const [redefinindoId, setRedefinindoId] = useState<string | null>(null);
  const [usuarioParaRedefinir, setUsuarioParaRedefinir] = useState<UsuarioRow | null>(null);
  const [credenciaisTemporarias, setCredenciaisTemporarias] = useState<{
    nome: string;
    email: string;
    cargo: string;
    senha: string;
  } | null>(null);
  const [copiado, setCopiado] = useState(false);

  const podeGerirSenhas = user?.role === 'ADMIN' || user?.role === 'GESTOR_SEMEC';
  const podeRedefinirUsuario = (u: UsuarioRow) => {
    if (!podeGerirSenhas || !u.email) return false;
    if (u.id === user?.id || u.cargo === 'ADMIN') return false;
    if (user?.role === 'GESTOR_SEMEC' && u.cargo === 'GESTOR_SEMEC') return false;
    return true;
  };

  const [usuarios, setUsuarios] = useState<UsuarioRow[]>([]);
  const [escolas, setEscolas] = useState<EscolaRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = useState('');
  const [filtroCargo, setFiltroCargo] = useState('TODOS');
  const [selecao, setSelecao] = useState<SelecaoUsuarios>(null);

  const CARGOS = ['TODOS', 'ADMIN', 'GESTOR_SEMEC', 'GESTOR', 'SECRETARIO', 'PROFESSOR', 'ALUNO'];

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      let escQuery = supabase
        .from('escolas')
        .select('id, nome, logo_url')
        .eq('status', 'Ativa')
        .order('nome');
      if (redeId) {
        escQuery = escQuery.eq('rede_id', redeId);
      }
      const { data: escData } = await escQuery;
      if (escData) setEscolas(escData);

      let usuQuery = supabase
        .from('usuarios')
        .select('id, nome_completo, email, cargo, escola_id, rede_id, criado_em')
        .order('id');
      if (redeId) {
        // Inclui rede_id nulo para filtrar em memória por escola_id da rede
        // sem risco de URL longa com centenas de escolas no PostgREST.
        usuQuery = usuQuery.or(`rede_id.eq.${redeId},cargo.eq.ADMIN,rede_id.is.null`);
      }

      const { data: usuData } = await readAllRows<UsuarioRow>(usuQuery);
      if (usuData) {
        const escolaIdsDaRede = new Set((escData || []).map((e) => e.id).filter(Boolean));
        const filtrados = redeId
          ? usuData.filter(
              (u) =>
                u.cargo === 'ADMIN' ||
                u.rede_id === redeId ||
                (Boolean(u.escola_id) && escolaIdsDaRede.has(u.escola_id as string)),
            )
          : usuData;
        filtrados.sort((a, b) => new Date(b.criado_em || 0).getTime() - new Date(a.criado_em || 0).getTime());
        setUsuarios(filtrados);
      }
    } catch (err: unknown) {
      console.error(err);
      showError('Erro ao carregar usuários.');
    } finally {
      setLoading(false);
    }
  }, [showError, redeId]);

  useEffect(() => {
    setSelecao(null);
    fetchData();
  }, [fetchData]);

  const matchBuscaUsuario = (u: UsuarioRow, termo: string) => {
    const searchString = `${u.nome_completo || ''} ${u.email || ''}`.toLowerCase();
    return searchString.includes(termo);
  };

  const matchCargo = (u: UsuarioRow) => filtroCargo === 'TODOS' || u.cargo === filtroCargo;

  const countUsuariosEscola = (escolaId: string) =>
    usuarios.filter((u) => u.escola_id === escolaId && !isUsuarioSemEscola(u)).length;

  const usuariosGerais = usuarios.filter(isUsuarioSemEscola);
  const countGerais = usuariosGerais.length;

  const escolasFiltradas = escolas.filter((e) =>
    e.nome.toLowerCase().includes(busca.toLowerCase())
  );

  const escolaSelecionada =
    selecao && selecao !== 'GERAL' ? escolas.find((e) => e.id === selecao) ?? null : null;

  const usuariosDaSelecao = (() => {
    const termo = busca.toLowerCase();
    let base: UsuarioRow[];
    if (selecao === 'GERAL') {
      base = usuariosGerais;
    } else if (selecao) {
      base = usuarios.filter((u) => u.escola_id === selecao && !isUsuarioSemEscola(u));
    } else {
      base = [];
    }
    return base.filter((u) => matchCargo(u) && matchBuscaUsuario(u, termo));
  })();

  const criarGestorSemec = async (event: React.FormEvent) => {
    event.preventDefault();
    const nome = formSemec.nome.trim();
    const email = formSemec.email.trim().toLowerCase();
    const senha = formSemec.senha;
    if (!nome || !email) {
      showError('Informe nome e e-mail.');
      return;
    }
    if (senha.length < 8 || !/[a-zA-Z]/.test(senha) || !/\d/.test(senha)) {
      showError('A senha deve ter no mínimo 8 caracteres, com letra e número.');
      return;
    }
    setSalvando(true);
    const { data, error } = await supabase.functions.invoke('admin-create-user', {
      body: { nome, email, senha, cargo: 'GESTOR_SEMEC', escola_id: '' },
    });
    setSalvando(false);
    if (error || data?.error) {
      showError(data?.error || 'Não foi possível criar o gestor SEMEC.');
      return;
    }
    showSuccess('Gestor SEMEC cadastrado. No primeiro acesso a senha precisa ser trocada.');
    setFormSemec({ nome: '', email: '', senha: '' });
    setCadastroAberto(false);
    fetchData();
  };

  const confirmarRedefinicaoSenha = async () => {
    const alvo = usuarioParaRedefinir;
    if (!alvo?.email) return;
    const novaSenha = gerarSenhaTemporaria(alvo.cargo === 'ALUNO' ? 12 : 10);
    setRedefinindoId(alvo.id);
    try {
      const { data, error } = await supabase.functions.invoke('admin-create-user', {
        body: { action: 'reset-user-password', email: alvo.email.trim().toLowerCase(), senha: novaSenha },
      });
      if (error || data?.error) {
        let detail = data?.error || '';
        if (!detail && error && typeof error === 'object' && 'context' in error) {
          try {
            const body = await (error as { context?: Response }).context?.json();
            if (body?.error && typeof body.error === 'string') detail = body.error;
          } catch {
            // ignora erro de parse
          }
        }
        showError(detail || error?.message || 'Não foi possível gerar nova senha temporária.');
        return;
      }
      setUsuarioParaRedefinir(null);
      setCopiado(false);
      setCredenciaisTemporarias({
        nome: alvo.nome_completo || alvo.email,
        email: alvo.email.trim().toLowerCase(),
        cargo: alvo.cargo,
        senha: novaSenha,
      });
      showSuccess('Nova senha temporária gerada. Ela será exibida apenas uma vez.');
    } catch (err: unknown) {
      console.error('Erro ao redefinir senha:', err);
      showError('Não foi possível gerar nova senha temporária.');
    } finally {
      setRedefinindoId(null);
    }
  };

  const copiarCredenciais = async () => {
    if (!credenciaisTemporarias) return;
    const texto = `Acesso DC Digital\nNome: ${credenciaisTemporarias.nome}\nPerfil: ${credenciaisTemporarias.cargo}\nE-mail: ${credenciaisTemporarias.email}\nSenha temporária: ${credenciaisTemporarias.senha}\n(No primeiro acesso será solicitada a troca da senha.)`;
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      showSuccess('Credenciais copiadas.');
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      showError('Não foi possível copiar automaticamente.');
    }
  };

  const getEscolaNome = (escolaId?: string, cargo?: string) => {
    if (cargo === 'GESTOR_SEMEC') return 'Rede municipal';
    if (cargo === 'ADMIN') return 'Sistema';
    if (!escolaId) return 'Sem vínculo';
    const esc = escolas.find((e) => e.id === escolaId);
    return esc ? esc.nome : '-';
  };

  const getCargoConfig = (cargo: string): { icon: React.ReactNode; tone: Tone } => {
    switch (cargo) {
      case 'ADMIN':
        return { icon: <Shield className="h-3.5 w-3.5" />, tone: 'primary' };
      case 'GESTOR_SEMEC':
        return { icon: <Landmark className="h-3.5 w-3.5" />, tone: 'info' };
      case 'GESTOR':
        return { icon: <Briefcase className="h-3.5 w-3.5" />, tone: 'primary' };
      case 'SECRETARIO':
        return { icon: <Key className="h-3.5 w-3.5" />, tone: 'success' };
      case 'PROFESSOR':
        return { icon: <GraduationCap className="h-3.5 w-3.5" />, tone: 'warning' };
      case 'ALUNO':
        return { icon: <User className="h-3.5 w-3.5" />, tone: 'neutral' };
      default:
        return { icon: <User className="h-3.5 w-3.5" />, tone: 'neutral' };
    }
  };

  const voltarParaGrade = () => {
    setSelecao(null);
    setBusca('');
    setFiltroCargo('TODOS');
  };

  const tituloSelecao =
    selecao === 'GERAL' ? 'Usuários sem vínculo escolar' : escolaSelecionada?.nome || 'Usuários';

  const renderListaUsuarios = () => {
    if (loading) {
      return <TableSkeleton rows={6} cols={selecao === 'GERAL' ? 5 : 4} />;
    }

    if (usuariosDaSelecao.length === 0) {
      return (
        <EmptyPanel
          icon={<Users className="h-5 w-5" />}
          title="Nenhum usuário encontrado"
          description="Ajuste o perfil ou termo de busca para visualizar as contas."
        />
      );
    }

    return (
      <>
        <div className="space-y-3 md:hidden">
          {usuariosDaSelecao.map((u) => {
            const config = getCargoConfig(u.cargo);
            return (
              <article key={u.id} className="dd-card space-y-3 p-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--dd-primary-soft)] text-xs font-bold text-[var(--dd-primary)]">
                    {u.nome_completo ? u.nome_completo.substring(0, 2).toUpperCase() : 'US'}
                  </div>
                  <div className="min-w-0">
                    <h4 className="truncate text-sm font-semibold text-[var(--dd-ink)]">{u.nome_completo || 'Sem nome'}</h4>
                    <p className="truncate text-xs text-[var(--dd-ink-muted)]">{u.email || '—'}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={config.tone}>
                    <span className="inline-flex items-center gap-1.5">
                      {config.icon}
                      {u.cargo}
                    </span>
                  </StatusBadge>
                  {selecao === 'GERAL' && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--dd-ink-muted)]">
                      <Building2 className="h-3.5 w-3.5 text-[var(--dd-ink-subtle)]" />
                      {getEscolaNome(u.escola_id, u.cargo)}
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <p className="text-xs dd-tabular text-[var(--dd-ink-subtle)]">
                    Criado em {new Date(u.criado_em).toLocaleDateString('pt-BR')}
                  </p>
                  {podeRedefinirUsuario(u) && (
                    <button
                      type="button"
                      onClick={() => setUsuarioParaRedefinir(u)}
                      disabled={redefinindoId === u.id}
                      className="dd-btn-secondary h-8 gap-1.5 px-2.5 text-xs"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Nova senha
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>

        <div className="dd-table-wrap hidden md:block">
          <div className="overflow-x-auto">
            <table className="dd-table w-full text-left">
              <thead>
                <tr>
                  <th>Usuário</th>
                  <th>Contato / E-mail</th>
                  <th>Perfil</th>
                  {selecao === 'GERAL' && <th>Escopo</th>}
                  <th>Data de criação</th>
                  {podeGerirSenhas && <th className="text-right">Ações</th>}
                </tr>
              </thead>
              <tbody>
                {usuariosDaSelecao.map((u) => {
                  const config = getCargoConfig(u.cargo);
                  return (
                    <tr key={u.id}>
                      <td>
                        <div className="flex items-center gap-3">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--dd-primary-soft)] text-xs font-semibold text-[var(--dd-primary)]">
                            {u.nome_completo ? u.nome_completo.substring(0, 2).toUpperCase() : 'US'}
                          </div>
                          <span className="text-sm font-medium text-[var(--dd-ink)]">{u.nome_completo || 'Sem nome'}</span>
                        </div>
                      </td>
                      <td>
                        <div className="flex items-center gap-2 text-xs text-[var(--dd-ink-muted)]">
                          <Mail className="h-3.5 w-3.5 shrink-0 text-[var(--dd-ink-subtle)]" />
                          {u.email || '—'}
                        </div>
                      </td>
                      <td>
                        <StatusBadge tone={config.tone}>
                          <span className="inline-flex items-center gap-1.5">
                            {config.icon}
                            {u.cargo}
                          </span>
                        </StatusBadge>
                      </td>
                      {selecao === 'GERAL' && (
                        <td>
                          <div className="flex items-center gap-2 text-xs font-medium text-[var(--dd-ink-muted)]">
                            <Building2 className="h-3.5 w-3.5 shrink-0 text-[var(--dd-ink-subtle)]" />
                            <span className="max-w-[200px] truncate" title={getEscolaNome(u.escola_id, u.cargo)}>
                              {getEscolaNome(u.escola_id, u.cargo)}
                            </span>
                          </div>
                        </td>
                      )}
                      <td>
                        <span className="text-xs dd-tabular text-[var(--dd-ink-muted)]">
                          {new Date(u.criado_em).toLocaleDateString('pt-BR')}
                        </span>
                      </td>
                      {podeGerirSenhas && (
                        <td className="text-right">
                          {podeRedefinirUsuario(u) ? (
                            <button
                              type="button"
                              onClick={() => setUsuarioParaRedefinir(u)}
                              disabled={redefinindoId === u.id}
                              className="dd-btn-secondary inline-flex h-8 items-center gap-1.5 px-2.5 text-xs"
                              title="Gerar nova senha temporária"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                              Nova senha
                            </button>
                          ) : (
                            <span className="text-xs text-[var(--dd-ink-subtle)]">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {!selecao ? (
        <div className="flex flex-col justify-between gap-4 border-b border-[var(--dd-border)] pb-4 md:flex-row md:items-center">
          <div>
            <h3 className="flex items-center gap-2 text-base font-semibold text-[var(--dd-ink)]">
              <Users className="h-4 w-4 text-[var(--dd-primary)]" />
              Usuários de acesso
            </h3>
            <p className="mt-0.5 text-xs text-[var(--dd-ink-muted)]">
              Contas de login no sistema (independente da matrícula escolar dos alunos).
            </p>
          </div>
          <div className="relative w-full shrink-0 sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
            <input
              type="text"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Filtrar escolas..."
              className="dd-input h-9 pl-9 text-sm"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="dd-card p-5">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3 sm:items-center sm:gap-4">
                <button
                  type="button"
                  onClick={voltarParaGrade}
                  className="dd-btn-secondary h-10 w-10 shrink-0 p-0"
                  title="Voltar"
                  aria-label="Voltar para a grade de escolas"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {selecao === 'GERAL' ? (
                      <Network className="h-4 w-4 text-[var(--dd-primary)]" />
                    ) : (
                      <Building2 className="h-4 w-4 text-[var(--dd-primary)]" />
                    )}
                    <h3 className="truncate text-lg font-semibold text-[var(--dd-ink)]">{tituloSelecao}</h3>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--dd-ink-muted)]">
                    {selecao === 'GERAL'
                      ? 'ADMIN, GESTOR_SEMEC e contas sem escola vinculada.'
                      : 'Contas vinculadas a esta unidade escolar.'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 self-start sm:self-center">
                <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-3.5 py-2 text-center">
                  <span className="block text-[11px] font-medium text-[var(--dd-ink-subtle)]">Total</span>
                  <span className="text-lg font-bold dd-tabular text-[var(--dd-ink)]">
                    {usuariosDaSelecao.length.toString().padStart(2, '0')}
                  </span>
                </div>
                {escolaSelecionada && (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--dd-border)] bg-white p-1">
                    <img
                      src={getEscolaLogo(escolaSelecionada)}
                      alt={`Logo ${escolaSelecionada.nome}`}
                      className="max-h-full max-w-full object-contain"
                      onError={(e) => {
                        if (!e.currentTarget.src.endsWith('/semed.png')) {
                          e.currentTarget.src = '/semed.png';
                        }
                      }}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="dd-card flex flex-col justify-between gap-3 p-4 lg:flex-row lg:items-center">
            <div className="flex flex-wrap gap-1 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-1">
              {CARGOS.map((cargo) => (
                <button
                  key={cargo}
                  type="button"
                  onClick={() => setFiltroCargo(cargo)}
                  className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    filtroCargo === cargo
                      ? 'bg-[var(--dd-surface)] text-[var(--dd-primary)] shadow-xs'
                      : 'text-[var(--dd-ink-muted)] hover:text-[var(--dd-ink)]'
                  }`}
                >
                  {cargo}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {selecao === 'GERAL' && (filtroCargo === 'GESTOR_SEMEC' || filtroCargo === 'TODOS') && (
                <button
                  type="button"
                  onClick={() => setCadastroAberto(true)}
                  className="dd-btn-primary h-9 gap-1.5 px-3.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Gestor SEMEC
                </button>
              )}
              <div className="relative w-full shrink-0 sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
                <input
                  type="text"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar por nome ou e-mail..."
                  className="dd-input h-9 pl-9 text-sm"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      <div>
        {!selecao ? (
          loading ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="dd-card space-y-4 p-5">
                  <Skeleton className="h-10 w-10 rounded-xl" />
                  <Skeleton className="h-5 w-3/4" />
                  <Skeleton className="h-7 w-1/3" />
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {(!busca.trim() ||
                'geral sem vínculo admin semec rede municipal sistema'.includes(busca.toLowerCase().trim())) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelecao('GERAL');
                    setBusca('');
                    setFiltroCargo('TODOS');
                  }}
                  className="dd-card dd-card-interactive group flex flex-col justify-between p-5 text-left"
                >
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--dd-info-soft)] text-[var(--dd-info)] transition-colors duration-200 group-hover:bg-[var(--dd-info)] group-hover:text-white">
                      <Users className="h-5 w-5" />
                    </div>
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--dd-border)] bg-[var(--dd-info-soft)] text-[var(--dd-info)]">
                      <Network className="h-5 w-5" />
                    </div>
                  </div>
                  <div>
                    <h4 className="text-base font-semibold leading-snug text-[var(--dd-ink)] transition-colors group-hover:text-[var(--dd-info)]">
                      Geral — sem vínculo
                    </h4>
                    <p className="mt-1 text-xs text-[var(--dd-ink-muted)]">
                      ADMIN, SEMEC e contas sem escola
                    </p>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-[var(--dd-border)] pt-3">
                    <div>
                      <span className="block text-[11px] font-medium text-[var(--dd-ink-subtle)]">Contas</span>
                      <span className="text-xl font-bold dd-tabular text-[var(--dd-ink)]">
                        {countGerais.toString().padStart(2, '0')}
                      </span>
                    </div>
                    <div className="rounded-lg bg-[var(--dd-surface-alt)] p-2 text-[var(--dd-ink-muted)] transition-colors group-hover:bg-[var(--dd-info-soft)] group-hover:text-[var(--dd-info)]">
                      <ChevronRight className="h-4 w-4" />
                    </div>
                  </div>
                </button>
              )}

              {escolasFiltradas.map((escola) => {
                const count = countUsuariosEscola(escola.id);
                return (
                  <button
                    key={escola.id}
                    type="button"
                    onClick={() => {
                      setSelecao(escola.id);
                      setBusca('');
                      setFiltroCargo('TODOS');
                    }}
                    className="dd-card dd-card-interactive group flex flex-col justify-between p-5 text-left"
                  >
                    <div className="mb-4 flex items-start justify-between gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] transition-colors duration-200 group-hover:bg-[var(--dd-primary-solid)] group-hover:text-[var(--dd-primary-fg)]">
                        <Building2 className="h-5 w-5" />
                      </div>
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--dd-border)] bg-white p-1">
                        <img
                          src={getEscolaLogo(escola)}
                          alt={`Logo ${escola.nome}`}
                          className="max-h-full max-w-full object-contain"
                          onError={(e) => {
                            if (!e.currentTarget.src.endsWith('/semed.png')) {
                              e.currentTarget.src = '/semed.png';
                            }
                          }}
                        />
                      </div>
                    </div>
                    <h4 className="mb-4 text-base font-semibold leading-snug text-[var(--dd-ink)] transition-colors group-hover:text-[var(--dd-primary)]">
                      {escola.nome}
                    </h4>
                    <div className="mt-auto flex items-center justify-between border-t border-[var(--dd-border)] pt-3">
                      <div>
                        <span className="block text-[11px] font-medium text-[var(--dd-ink-subtle)]">Contas</span>
                        <span className="text-xl font-bold dd-tabular text-[var(--dd-ink)]">
                          {count.toString().padStart(2, '0')}
                        </span>
                      </div>
                      <div className="rounded-lg bg-[var(--dd-surface-alt)] p-2 text-[var(--dd-ink-muted)] transition-colors group-hover:bg-[var(--dd-primary-soft)] group-hover:text-[var(--dd-primary)]">
                        <ChevronRight className="h-4 w-4" />
                      </div>
                    </div>
                  </button>
                );
              })}

              {escolasFiltradas.length === 0 && busca !== '' && (
                <div className="col-span-full">
                  <EmptyPanel
                    icon={<Building2 className="h-5 w-5" />}
                    title="Nenhuma escola encontrada"
                    description="Nenhuma escola encontrada com este filtro."
                  />
                </div>
              )}
            </div>
          )
        ) : (
          renderListaUsuarios()
        )}
      </div>

      <Modal
        isOpen={cadastroAberto}
        onClose={() => setCadastroAberto(false)}
        title="Cadastrar gestor SEMEC"
        description="Este perfil vê e gerencia escolas, turmas, professores e alunos de toda a rede. Não acessa frequência nem nota."
        icon={<Landmark className="h-5 w-5" />}
        size="md"
        footer={
          <div className="flex w-full justify-end gap-2">
            <button
              type="button"
              onClick={() => setCadastroAberto(false)}
              className="dd-btn-secondary h-9 px-4 text-xs"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="form-gestor-semec"
              disabled={salvando}
              className="dd-btn-primary h-9 px-4 text-xs"
            >
              {salvando ? 'Salvando...' : 'Cadastrar'}
            </button>
          </div>
        }
      >
        <form id="form-gestor-semec" onSubmit={criarGestorSemec} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="semec-nome" className="block text-xs font-medium text-[var(--dd-ink-muted)]">
              Nome
            </label>
            <input
              id="semec-nome"
              value={formSemec.nome}
              onChange={(event) => setFormSemec({ ...formSemec, nome: event.target.value })}
              className="dd-input h-10 text-sm"
              required
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="semec-email" className="block text-xs font-medium text-[var(--dd-ink-muted)]">
              E-mail
            </label>
            <input
              id="semec-email"
              type="email"
              value={formSemec.email}
              onChange={(event) => setFormSemec({ ...formSemec, email: event.target.value })}
              className="dd-input h-10 text-sm"
              required
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="semec-senha" className="block text-xs font-medium text-[var(--dd-ink-muted)]">
              Senha temporária
            </label>
            <CampoSenha
              id="semec-senha"
              value={formSemec.senha}
              onChange={(event) => setFormSemec({ ...formSemec, senha: event.target.value })}
              className="dd-input h-10 text-sm"
              minLength={8}
              autoComplete="new-password"
              required
            />
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={!!usuarioParaRedefinir}
        onClose={() => {
          if (!redefinindoId) setUsuarioParaRedefinir(null);
        }}
        title="Gerar nova senha temporária"
        description="A senha atual desta conta será substituída imediatamente e o usuário precisará trocá-la no próximo login."
        icon={<KeyRound className="h-5 w-5" />}
        size="md"
        footer={
          <div className="flex w-full justify-end gap-2">
            <button
              type="button"
              onClick={() => setUsuarioParaRedefinir(null)}
              disabled={!!redefinindoId}
              className="dd-btn-secondary h-9 px-4 text-xs"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={confirmarRedefinicaoSenha}
              disabled={!!redefinindoId}
              className="dd-btn-primary h-9 px-4 text-xs"
            >
              {redefinindoId ? 'Gerando...' : 'Gerar nova senha'}
            </button>
          </div>
        }
      >
        {usuarioParaRedefinir && (
          <div className="space-y-2 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-4 text-sm">
            <p className="font-semibold text-[var(--dd-ink)]">
              {usuarioParaRedefinir.nome_completo || 'Sem nome'}
            </p>
            <p className="text-xs text-[var(--dd-ink-muted)]">{usuarioParaRedefinir.email}</p>
            <p className="text-xs font-medium text-[var(--dd-ink-subtle)]">
              Perfil: {usuarioParaRedefinir.cargo}
            </p>
          </div>
        )}
      </Modal>

      <Modal
        isOpen={!!credenciaisTemporarias}
        onClose={() => setCredenciaisTemporarias(null)}
        title="Nova senha temporária gerada"
        description="Anote ou copie agora — por segurança, esta senha não será exibida novamente."
        icon={<KeyRound className="h-5 w-5" />}
        size="md"
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={copiarCredenciais}
              className="dd-btn-secondary h-9 gap-1.5 px-4 text-xs"
            >
              {copiado ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiado ? 'Copiado' : 'Copiar credenciais'}
            </button>
            <button
              type="button"
              onClick={() => setCredenciaisTemporarias(null)}
              className="dd-btn-primary h-9 px-4 text-xs"
            >
              Fechar
            </button>
          </div>
        }
      >
        {credenciaisTemporarias && (
          <div className="space-y-3 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-4 text-sm">
            <div>
              <span className="block text-[11px] font-medium text-[var(--dd-ink-subtle)]">Usuário</span>
              <span className="font-semibold text-[var(--dd-ink)]">
                {credenciaisTemporarias.nome} ({credenciaisTemporarias.cargo})
              </span>
            </div>
            <div>
              <span className="block text-[11px] font-medium text-[var(--dd-ink-subtle)]">E-mail de acesso</span>
              <span className="font-mono text-xs text-[var(--dd-ink)]">{credenciaisTemporarias.email}</span>
            </div>
            <div>
              <span className="block text-[11px] font-medium text-[var(--dd-ink-subtle)]">Senha temporária</span>
              <span className="inline-block rounded-lg border border-[var(--dd-border)] bg-white px-3 py-1.5 font-mono text-base font-bold tracking-wider text-[var(--dd-primary)] select-all">
                {credenciaisTemporarias.senha}
              </span>
            </div>
            <p className="text-xs text-[var(--dd-ink-muted)]">
              No primeiro acesso com esta senha, o sistema solicitará a definição de uma nova senha pessoal.
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}
