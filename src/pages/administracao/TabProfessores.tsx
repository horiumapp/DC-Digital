import React, { useState, useEffect } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../lib/supabase';
import { Search, Plus, Edit2, Trash2, Building2, User, ArrowLeft, ChevronRight, Calendar, Clock, X, Download, Upload, KeyRound, Copy, Check } from 'lucide-react';
import NovoProfessorModal, { type NovoProfessorFormData } from '../../components/NovoProfessorModal';
import ConfirmActionModal from '../../components/ConfirmActionModal';
import GerenciarAlocacoesModal from '../../components/GerenciarAlocacoesModal';
import ScheduleModal from '../../components/ScheduleModal';
import ImportCsvModal, { type PreviewColumn } from '../../components/common/ImportCsvModal';
import {
  exportProfessoresToCsv,
  getProfessoresTemplateCsv,
  parseProfessoresCsv,
  downloadCsvFile
} from '../../utils/csvImportExport';
import { gerarSenhaTemporaria } from '../../utils/senhaTemporaria';
import { formatCpfObscured } from '../../utils/formatters';

const DEPARTAMENTOS = ['Geral', 'BIOLÓGICAS', 'HUMANAS', 'EXATAS', 'LINGUAGENS'];
const DISCIPLINAS = [
  'Português', 'Matemática', 'Ciências', 'História', 'Geografia',
  'Artes', 'Educação Física', 'Inglês', 'Ensino Religioso'
];

import { useToast } from '../../components/common/Toast';
import { readAllRows } from '../../services/pagination';
import { getEscolaLogo } from '../../utils/escolaUtils';
import { translateSupabaseError } from '../../utils/supabaseErrors';
import { EmptyPanel, Modal, Skeleton, StatusBadge } from '../../components/ui/UIPrimitives';

export interface ProfessorRow {
  id: string;
  nome: string;
  email: string;
  cpf?: string;
  telefone?: string;
  vinculo?: string;
  status?: string;
  senha?: string;
  departamento?: string;
  disciplinas?: string[];
  usuario_id?: string;
  alocacoes_count?: number;
  professor_alocacoes?: { id?: string; escola_id: string; turno?: string; escolas?: { nome?: string } | { nome?: string }[] }[];
  professor_horarios?: { id?: string; escola_id?: string; dia_semana?: number; tipo_grade?: string }[];
}

export interface EscolaOption {
  id: string;
  nome: string;
  logo_url?: string;
}

export default function TabProfessores({ redeId }: { redeId?: string } = {}) {
  const { user } = useAuth();
  const { showError, showWarning, showSuccess } = useToast();
  const [buscaProfessor, setBuscaProfessor] = useState('');
  const [isNovoProfessorModalOpen, setIsNovoProfessorModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [professorParaEditar, setProfessorParaEditar] = useState<ProfessorRow | null>(null);
  const [professorParaExcluir, setProfessorParaExcluir] = useState<ProfessorRow | null>(null);
  const [isAlocacoesModalOpen, setIsAlocacoesModalOpen] = useState(false);
  const [professorParaAlocar, setProfessorParaAlocar] = useState<ProfessorRow | null>(null);
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [professorParaHorario, setProfessorParaHorario] = useState<ProfessorRow | null>(null);
  const [credenciaisCriadas, setCredenciaisCriadas] = useState<{ nome: string; email: string; senha: string } | null>(null);
  const [credenciaisLote, setCredenciaisLote] = useState<{ nome: string; email: string; senha: string }[] | null>(null);
  const [copiado, setCopiado] = useState(false);

  const [professores, setProfessores] = useState<ProfessorRow[]>([]);
  const [escolas, setEscolas] = useState<EscolaOption[]>([]);
  const [selectedEscola, setSelectedEscola] = useState<EscolaOption | null>(null);
  const [loading, setLoading] = useState(true);

  // Estado para o formulário inline
  const [inlineFormData, setInlineFormData] = useState({
    nome: '',
    email: '',
    senha: '',
    departamento: 'Geral',
    disciplinas: [] as string[]
  });
  
  const [novaDisciplinaInline, setNovaDisciplinaInline] = useState('');
  const [showNovaDisciplinaInline, setShowNovaDisciplinaInline] = useState(false);

  const handleAddCustomDisciplinaInline = () => {
    if (novaDisciplinaInline.trim() && !inlineFormData.disciplinas.includes(novaDisciplinaInline.trim())) {
      setInlineFormData(prev => ({
        ...prev,
        disciplinas: [...prev.disciplinas, novaDisciplinaInline.trim()]
      }));
      setNovaDisciplinaInline('');
      setShowNovaDisciplinaInline(false);
    }
  };

  useEffect(() => {
    setSelectedEscola(null);
    fetchInitialData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [redeId]);

  // Fase 2: Se o usuário é GESTOR ou SECRETARIO, auto-selecionar a escola dele
  useEffect(() => {
    if ((user?.role === 'GESTOR' || user?.role === 'SECRETARIO') && user.escola_id && escolas.length > 0 && !selectedEscola) {
      const minhaEscola = escolas.find(e => e.id === user.escola_id);
      if (minhaEscola) {
        setSelectedEscola(minhaEscola);
      }
    }
  }, [user, escolas, selectedEscola]);

  async function fetchInitialData() {
    setLoading(true);
    await Promise.all([fetchProfessores(), fetchEscolas()]);
    setLoading(false);
  };

  async function fetchEscolas() {
    let query = supabase
      .from('escolas')
      .select('id, nome, logo_url')
      .eq('status', 'Ativa')
      .order('nome');
    if (redeId) {
      query = query.eq('rede_id', redeId);
    }
    const { data, error } = await query;
    
    // BUG-06 FIX: tratar erro silenciado anteriormente
    if (error) {
      console.error('Erro ao carregar escolas:', error);
      showError('Não foi possível carregar a lista de escolas.');
      return;
    }
    if (data) setEscolas(data);
  };

  async function fetchProfessores() {
    // SEC-04 FIX: especificar campos em vez de select('*') para evitar expor CPF e dados desnecessários
    try {
      const query = supabase
        .from('professores')
        .select('id, nome, email, status, departamento, disciplinas, vinculo, telefone, usuario_id, professor_alocacoes(id, escola_id, turno, escolas(nome)), professor_horarios(id, escola_id, tipo_grade)')
        .order('nome');
        
      const { data } = await readAllRows<ProfessorRow>(query.order('id'));
      if (data) {
        let lista = data;
        const podeVerCpf = user?.role === 'ADMIN' || user?.role === 'GESTOR' || user?.role === 'SECRETARIO' || user?.role === 'GESTOR_SEMEC';
        if (podeVerCpf && lista.length > 0) {
          const { data: cpfs } = await supabase.rpc('cpfs_de_professores', {
            p_ids: lista.map((professor) => professor.id),
          });
          const porId = new Map<string, string | undefined>(
            (cpfs || []).map((row: { id: string; cpf: string | null }): [string, string | undefined] => [row.id, row.cpf || undefined]),
          );
          lista = lista.map((professor) => ({ ...professor, cpf: porId.get(professor.id) }));
        }
        setProfessores(lista);
      }
    } catch (error) {
      console.error("Erro ao carregar professores e alocações:", error);
      showError("Não foi possível carregar a lista de professores.");
    } finally {
      setLoading(false);
    }
  };

  const handleSaveProfessor = async (novoProfessor: NovoProfessorFormData | ProfessorRow) => {
    const professorData = {
      nome: novoProfessor.nome,
      email: novoProfessor.email,
      telefone: novoProfessor.telefone,
      vinculo: novoProfessor.vinculo,
      status: novoProfessor.status,
      departamento: novoProfessor.departamento,
      disciplinas: novoProfessor.disciplinas
    };

    if (professorParaEditar) {
      // `email` e `cpf` não possuem GRANT UPDATE para authenticated (segurança);
      // atualizamos apenas os campos editáveis e selecionamos colunas permitidas.
      const updatePayload = {
        nome: professorData.nome,
        telefone: professorData.telefone,
        vinculo: professorData.vinculo,
        status: professorData.status,
        departamento: professorData.departamento,
        disciplinas: professorData.disciplinas,
      };
      const { data: updatedData, error } = await supabase
        .from('professores')
        .update(updatePayload)
        .eq('id', professorParaEditar.id)
        .select('id, nome, email, telefone, vinculo, status, departamento, disciplinas, usuario_id');

      if (error) {
        console.error("Erro ao atualizar:", error);
        showError(translateSupabaseError(error));
      } else if (!updatedData || updatedData.length === 0) {
        showWarning("Nenhum registro foi atualizado. Verifique suas permissões.");
      } else {
        if (user?.role === 'ADMIN') {
          const { error: cpfError } = await supabase.rpc('definir_cpf_professor', {
            p_id: professorParaEditar.id,
            p_cpf: novoProfessor.cpf || null,
          });
          if (cpfError) {
            showError("Erro ao atualizar o CPF: " + cpfError.message);
            return;
          }
        }
        const targetEscolaId = selectedEscola?.id || professorParaEditar.professor_alocacoes?.[0]?.escola_id || user?.escola_id;
        if (novoProfessor.email && !professorParaEditar.usuario_id && targetEscolaId) {
          const senhaDeAcesso = novoProfessor.senha?.trim() || gerarSenhaTemporaria();
          try {
            const { data: authData, error: authError } = await supabase.functions.invoke('admin-create-user', {
              body: {
                nome: novoProfessor.nome,
                email: novoProfessor.email.trim().toLowerCase(),
                senha: senhaDeAcesso,
                cargo: 'PROFESSOR',
                escola_id: targetEscolaId,
              },
            });
            if (!authError && !authData?.error) {
              setCredenciaisCriadas({
                nome: novoProfessor.nome,
                email: novoProfessor.email.trim().toLowerCase(),
                senha: senhaDeAcesso,
              });
              showSuccess(`Dados atualizados e conta criada para ${novoProfessor.nome}. Anote a senha temporária.`);
            } else {
              showSuccess(`Dados do(a) professor(a) ${novoProfessor.nome} atualizados com sucesso!`);
            }
          } catch (e) {
            console.warn("Aviso ao criar conta durante edição:", e);
            showSuccess(`Dados do(a) professor(a) ${novoProfessor.nome} atualizados com sucesso!`);
          }
        } else {
          showSuccess(`Dados do(a) professor(a) ${novoProfessor.nome} atualizados com sucesso!`);
        }
        fetchProfessores();
        setProfessorParaEditar(null);
        setIsNovoProfessorModalOpen(false);
      }
    } else {
      // Limpa chaves vazias para não conflitar com constraints UNIQUE (tipo cpf vazio)
      const dataToInsert: Record<string, string | null | string[] | undefined> = { ...professorData };
      if (!dataToInsert.email) dataToInsert.email = null;

      const { data: newProfData, error: rpcError } = await supabase.rpc('criar_professor_com_alocacao', {
        p_nome: dataToInsert.nome,
        p_email: dataToInsert.email || null,
        p_telefone: dataToInsert.telefone || null,
        p_departamento: dataToInsert.departamento || 'Geral',
        p_disciplinas: dataToInsert.disciplinas || [],
        p_escola_id: selectedEscola?.id || null,
        p_turno: 'Manhã',
        p_cpf: novoProfessor.cpf || null,
        p_vinculo: (dataToInsert.vinculo as string) || 'Efetivo',
        p_status: (dataToInsert.status as string) || 'Ativo',
      });

      if (rpcError) {
        console.error("Erro ao inserir:", rpcError);
        showError("Erro ao criar professor: " + rpcError.message);
      } else {
        const _newProf = newProfData as unknown as ProfessorRow | null;

        // Fase 2: Se forneceu e-mail, criar conta de acesso via Edge Function
        if (novoProfessor.email && selectedEscola) {
          const senhaDeAcesso = novoProfessor.senha?.trim() || gerarSenhaTemporaria();

          if (senhaDeAcesso.length >= 8) {
            try {
              const { data: authData, error: authError } = await supabase.functions.invoke('admin-create-user', {
                body: {
                  nome: novoProfessor.nome,
                  email: novoProfessor.email.trim().toLowerCase(),
                  senha: senhaDeAcesso,
                  cargo: 'PROFESSOR',
                  escola_id: selectedEscola.id,
                },
              });

              if (authError || authData?.error) {
                let detail = authData?.error || '';
                if (!detail && authError && typeof authError === 'object' && 'context' in authError) {
                  try {
                    const body = await (authError as { context?: Response }).context?.json();
                    if (body?.error && typeof body.error === 'string') detail = body.error;
                  } catch {
                    // ignore parse error
                  }
                }
                let msg = detail || authError?.message || 'Erro desconhecido';
                if (authData?.details) msg += ` - Detalhes: ${JSON.stringify(authData.details)}`;
                showWarning(`Professor cadastrado, mas não foi possível criar a conta de acesso: ${msg}`);
              } else {
                setCredenciaisCriadas({
                  nome: novoProfessor.nome,
                  email: novoProfessor.email.trim().toLowerCase(),
                  senha: senhaDeAcesso,
                });
                showSuccess(`Professor(a) ${novoProfessor.nome} cadastrado(a). Anote a senha temporária.`);
              }
            } catch (err: unknown) {
              console.error("Erro ao criar conta de acesso do professor:", err);
              showWarning('Professor cadastrado, mas houve um erro ao criar a conta de acesso.');
            }
          } else {
            showWarning('Professor cadastrado, mas a senha deve ter no mínimo 8 caracteres, incluindo letras e números, para criar conta de acesso.');
          }
        } else {
          showSuccess(`Professor(a) ${novoProfessor.nome} cadastrado(a) com sucesso!`);
        }

        fetchProfessores();
        setProfessorParaEditar(null);
        setIsNovoProfessorModalOpen(false);
        // Limpar form inline
        setInlineFormData({ nome: '', email: '', senha: '', departamento: 'Geral', disciplinas: [] });
      }
    }
  };

  const handleInlineSubmit = () => {
    if (!inlineFormData.nome) {
      showWarning("Por favor, informe o nome do professor.");
      return;
    }
    
    handleSaveProfessor({
      ...inlineFormData,
      email: inlineFormData.email || '',
      cpf: '',
      telefone: '',
      status: 'Ativo',
      vinculo: 'Efetivo'
    });
  };

  const handleEditProfessor = (professor: ProfessorRow) => {
    setProfessorParaEditar(professor);
    setIsNovoProfessorModalOpen(true);
  };

  const handleGerarOuResetarAcesso = async (prof: ProfessorRow) => {
    if (!prof.email) {
      showWarning(`O(a) professor(a) ${prof.nome} não possui e-mail cadastrado. Edite o cadastro e informe um e-mail para gerar o acesso.`);
      return;
    }

    const emailTrim = prof.email.trim().toLowerCase();
    const targetEscolaId = selectedEscola?.id || prof.professor_alocacoes?.[0]?.escola_id || user?.escola_id;

    if (!targetEscolaId) {
      showWarning('Não foi possível identificar a escola para vincular a conta do professor.');
      return;
    }

    const senhaTemporaria = gerarSenhaTemporaria();
    try {
      if (prof.usuario_id) {
        const { data, error } = await supabase.functions.invoke('admin-create-user', {
          body: { action: 'reset-professor-password', email: emailTrim, senha: senhaTemporaria }
        });

        if (error || data?.error) {
          const errorMsg = data?.error || error?.message || '';
          if (errorMsg.includes('não encontrada')) {
            const { data: createData, error: createError } = await supabase.functions.invoke('admin-create-user', {
              body: {
                nome: prof.nome,
                email: emailTrim,
                senha: senhaTemporaria,
                cargo: 'PROFESSOR',
                escola_id: targetEscolaId
              }
            });
            if (createError || createData?.error) {
              showError(`Não foi possível recriar a conta: ${createData?.error || createError?.message}`);
              return;
            }
          } else {
            showError(`Erro ao redefinir senha: ${errorMsg}`);
            return;
          }
        }

        setCredenciaisCriadas({
          nome: prof.nome,
          email: emailTrim,
          senha: senhaTemporaria
        });
        showSuccess(`Senha do(a) professor(a) ${prof.nome} redefinida. Anote a senha temporária antes de fechar.`);
      } else {
        const { data: createData, error: createError } = await supabase.functions.invoke('admin-create-user', {
          body: {
            nome: prof.nome,
            email: emailTrim,
            senha: senhaTemporaria,
            cargo: 'PROFESSOR',
            escola_id: targetEscolaId
          }
        });

        if (createError || createData?.error) {
          let detail = createData?.error || '';
          if (!detail && createError && typeof createError === 'object' && 'context' in createError) {
            try {
              const body = await (createError as { context?: Response }).context?.json();
              if (body?.error && typeof body.error === 'string') detail = body.error;
            } catch {
              // ignore parse error
            }
          }
          const msg = detail || createError?.message || 'Erro desconhecido';
          showError(`Não foi possível criar a conta de acesso: ${msg}`);
          return;
        }

        setCredenciaisCriadas({
          nome: prof.nome,
          email: emailTrim,
          senha: senhaTemporaria
        });
        showSuccess(`Conta de acesso criada para ${prof.nome}. Anote a senha temporária antes de fechar.`);
      }

      await fetchProfessores();
    } catch (err: unknown) {
      console.error('Erro ao gerar/redefinir acesso:', err);
      showError('Ocorreu um erro ao comunicar com o serviço de autenticação.');
    }
  };

  const confirmDeleteProfessor = async () => {
    if (!professorParaExcluir) return;

    if (user?.role === 'ADMIN') {
      // ADMIN: Exclusão mestre do professor em todo o sistema
      // Sem fallback no cliente: a RPC apaga horários, alocações e cadastro e revoga o login numa só transação.
      const { error: deleteError } = await supabase.rpc('admin_excluir_professor', {
        p_professor_id: professorParaExcluir.id
      });

      if (deleteError) {
        console.error("Erro ao deletar:", deleteError);
        showError("Erro ao deletar professor: " + deleteError.message);
      } else {
        let authRemoved = true;
        // Revogar conta Auth correspondente se o professor tiver email cadastrado
        if (professorParaExcluir.email) {
          try {
            const { data: authData, error: authError } = await supabase.functions.invoke('admin-create-user', {
              body: { action: 'delete-user', email: professorParaExcluir.email.trim().toLowerCase() },
            });
            if (authError || authData?.error) {
              console.warn('Aviso ao remover conta Auth do professor:', authError || authData?.error);
              authRemoved = false;
              showWarning('Professor excluído do banco, mas a conta de autenticação requer remoção manual ou não existia.');
            }
          } catch (e) {
            console.warn('Erro ao remover conta Auth do professor excluído:', e);
            authRemoved = false;
            showWarning('Professor excluído do banco, mas houve falha ao remover a conta de autenticação.');
          }
        }

        fetchProfessores();
        setProfessorParaExcluir(null);
        if (authRemoved) {
          showSuccess("Professor excluído com sucesso do sistema!");
        }
      }
    } else if (selectedEscola?.id) {
      // NÃO-ADMIN (GESTOR / SECRETARIO): Remove a alocação e horários do professor apenas nesta escola
      // Preserva o cadastro global e os vínculos com outras escolas da rede municipal via RPC atômica
      const { error: rpcError } = await supabase.rpc('desvincular_professor_escola', {
        p_professor_id: professorParaExcluir.id,
        p_escola_id: selectedEscola.id,
      });

      if (rpcError) {
        console.error("Erro ao desvincular professor da escola:", rpcError);
        showError("Erro ao desvincular professor: " + rpcError.message);
        return;
      }

      fetchProfessores();
      setProfessorParaExcluir(null);
      showSuccess(`Professor(a) desvinculado(a) da unidade ${selectedEscola.nome} com sucesso!`);
    } else {
      showWarning("Selecione uma escola para desvincular o professor.");
    }
  };

  const getProfessorCount = (escolaId: string) => {
    return professores.filter(p => 
      p.professor_alocacoes?.some((aloc: { escola_id: string }) => aloc.escola_id === escolaId)
    ).length;
  };

  const toggleDisciplinaInline = (disc: string) => {
    setInlineFormData(prev => ({
      ...prev,
      disciplinas: prev.disciplinas.includes(disc)
        ? prev.disciplinas.filter(d => d !== disc)
        : [...prev.disciplinas, disc]
    }));
  };

  const escolasFiltradas = escolas.filter(e => 
    e.nome.toLowerCase().includes(buscaProfessor.toLowerCase())
  );

  const professoresDaEscola = selectedEscola 
    ? professores.filter(p => 
        p.professor_alocacoes?.some((aloc: { escola_id: string }) => aloc.escola_id === selectedEscola.id) &&
        (p.nome.toLowerCase().includes(buscaProfessor.toLowerCase()) ||
         (p.cpf && p.cpf.includes(buscaProfessor)) ||
         (p.email && p.email.toLowerCase().includes(buscaProfessor.toLowerCase())))
      )
    : [];

  const handleExportProfessores = () => {
    const listToExport = selectedEscola ? professoresDaEscola : professores;
    if (listToExport.length === 0) {
      showWarning('Nenhum professor disponível para exportar.');
      return;
    }
    const csvContent = exportProfessoresToCsv(listToExport);
    const dateStr = new Date().toISOString().split('T')[0];
    const fileName = selectedEscola
      ? `professores_${selectedEscola.nome.replace(/\s+/g, '_')}_${dateStr}.csv`
      : `professores_todos_${dateStr}.csv`;
    downloadCsvFile(csvContent, fileName);
    showSuccess(`Professores exportados com sucesso (${listToExport.length} registros)!`);
  };

  const handleSaveImportProfessores = async (items: Array<{
    nome: string;
    email: string;
    cpf?: string;
    telefone?: string;
    departamento: string;
    disciplinas: string[];
    vinculo: string;
    status: string;
  }>) => {
    const targetEscolaId = selectedEscola?.id || ((user?.role === 'GESTOR' || user?.role === 'SECRETARIO') ? user?.escola_id : null) || null;

    if ((user?.role === 'GESTOR' || user?.role === 'SECRETARIO') && !targetEscolaId) {
      throw new Error('Identificação da escola não encontrada para o usuário atual.');
    }

    // Mapear professores já existentes por e-mail ou CPF para vincular caso já existam no cadastro global
    const existingByEmail = new Map<string, ProfessorRow>();
    const existingByCpf = new Map<string, ProfessorRow>();

    professores.forEach(p => {
      if (p.email) existingByEmail.set(p.email.trim().toLowerCase(), p);
      if (p.cpf) {
        const limpo = p.cpf.replace(/\D/g, '');
        if (limpo.length === 11) existingByCpf.set(limpo, p);
      }
    });

    const errors: string[] = [];
    const contasCriadas: { nome: string; email: string; senha: string }[] = [];
    let novosCount = 0;
    let vinculadosCount = 0;

    for (const p of items) {
      const emailTrim = p.email ? p.email.trim().toLowerCase() : null;
      const cpfLimpo = p.cpf ? p.cpf.replace(/\D/g, '') : null;

      // Verifica se o professor já existe no cadastro
      const existing = (emailTrim ? existingByEmail.get(emailTrim) : null) ||
                       (cpfLimpo ? existingByCpf.get(cpfLimpo) : null);

      if (existing) {
        // Se já existe e há escola de destino, assegura que está vinculado a ela
        if (targetEscolaId) {
          const jaAlocado = existing.professor_alocacoes?.some(a => a.escola_id === targetEscolaId);
          if (!jaAlocado) {
            const { error: alocError } = await supabase
              .from('professor_alocacoes')
              .insert({
                professor_id: existing.id,
                escola_id: targetEscolaId,
                turno: 'Manhã'
              });
            if (alocError) {
              console.warn(`Aviso ao vincular professor existente ${existing.nome}:`, alocError);
            } else {
              vinculadosCount++;
            }
          }
        }
      } else {
        // Professor novo: insere e aloca com a RPC autorizada criar_professor_com_alocacao
        const { data: newProf, error: rpcError } = await supabase.rpc('criar_professor_com_alocacao', {
          p_nome: p.nome.trim(),
          p_email: emailTrim,
          p_telefone: p.telefone ? p.telefone.trim() : null,
          p_departamento: p.departamento || 'Geral',
          p_disciplinas: p.disciplinas || [],
          p_escola_id: targetEscolaId,
          p_turno: 'Manhã',
          p_cpf: p.cpf ? p.cpf.trim() : null,
          p_vinculo: p.vinculo || 'Concursado',
          p_status: p.status || 'Ativo'
        });

        if (rpcError) {
          console.error(`Erro ao importar professor ${p.nome}:`, rpcError);
          errors.push(`${p.nome}: ${rpcError.message}`);
        } else {
          novosCount++;
          // Se o professor foi criado e tem e-mail e escola, provisiona a conta de acesso no Supabase Auth
          if (emailTrim && targetEscolaId) {
            const senhaTemporaria = gerarSenhaTemporaria();
            try {
              const { data: authData, error: authError } = await supabase.functions.invoke('admin-create-user', {
                body: {
                  nome: p.nome.trim(),
                  email: emailTrim,
                  senha: senhaTemporaria,
                  cargo: 'PROFESSOR',
                  escola_id: targetEscolaId
                }
              });
              if (!authError && !authData?.error) {
                contasCriadas.push({ nome: p.nome.trim(), email: emailTrim, senha: senhaTemporaria });
              }
            } catch (authErr) {
              console.warn(`Aviso ao provisionar conta Auth para ${p.nome}:`, authErr);
            }
          }
          // Se criado com sucesso, atualiza o mapa em memória para evitar colisões dentro do mesmo lote
          if (newProf && typeof newProf === 'object') {
            const row = newProf as ProfessorRow;
            if (row.email) existingByEmail.set(row.email.trim().toLowerCase(), row);
            if (row.cpf) {
              const c = row.cpf.replace(/\D/g, '');
              if (c) existingByCpf.set(c, row);
            }
          }
        }
      }
    }

    await fetchProfessores();
    if (contasCriadas.length === 1) setCredenciaisCriadas(contasCriadas[0]);
    else if (contasCriadas.length > 1) setCredenciaisLote(contasCriadas);

    if (errors.length > 0) {
      if (novosCount > 0 || vinculadosCount > 0) {
        showWarning(`Importação parcial: ${novosCount} cadastrados, ${vinculadosCount} vinculados. Houve ${errors.length} falha(s).`);
      } else {
        throw new Error(errors[0]);
      }
    }
  };

  const professorPreviewColumns: PreviewColumn<{
    nome: string;
    email: string;
    cpf?: string;
    telefone?: string;
    departamento: string;
    disciplinas: string[];
    vinculo: string;
    status: string;
  }>[] = [
    { header: 'Professor', accessor: (item) => <span className="font-semibold text-[var(--dd-ink)]">{item.nome}</span> },
    { header: 'E-mail', accessor: (item) => <span className="font-mono text-xs text-[var(--dd-ink-muted)]">{item.email}</span> },
    { header: 'Departamento', accessor: (item) => <span className="text-xs font-medium text-[var(--dd-ink-muted)]">{item.departamento}</span> },
    {
      header: 'Disciplinas',
      accessor: (item) => (
        <span className="text-xs text-[var(--dd-ink-subtle)]">
          {item.disciplinas.length > 0 ? item.disciplinas.join(', ') : 'Geral'}
        </span>
      )
    },
    { header: 'Vínculo', accessor: (item) => <span className="text-xs text-[var(--dd-ink-muted)]">{item.vinculo}</span> },
    {
      header: 'Status',
      accessor: (item) => (
        <StatusBadge tone={item.status === 'Inativo' ? 'danger' : 'success'}>
          {item.status || 'Ativo'}
        </StatusBadge>
      )
    }
  ];

  return (
    <div className="flex flex-col gap-6">
      {!selectedEscola ? (
        <div className="flex flex-col gap-4 border-b border-[var(--dd-border)] pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="text-base font-semibold text-[var(--dd-ink)]">
              Gerenciamento de professores
            </h3>
            <p className="mt-0.5 text-xs text-[var(--dd-ink-muted)]">
              Selecione uma escola para gerenciar o corpo docente, horários e acessos.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-60">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
              <input
                type="text"
                value={buscaProfessor}
                onChange={(e) => setBuscaProfessor(e.target.value)}
                placeholder="Filtrar escolas..."
                className="dd-input h-9 pl-9 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={handleExportProfessores}
              disabled={professores.length === 0}
              className="dd-btn-secondary h-9 gap-2 px-3.5 text-xs"
              title="Exportar todos os professores cadastrados para CSV"
            >
              <Download className="h-3.5 w-3.5 text-[var(--dd-success)]" />
              Exportar CSV
            </button>
            <button
              type="button"
              onClick={() => setIsImportModalOpen(true)}
              className="dd-btn-secondary h-9 gap-2 px-3.5 text-xs"
              title="Importar professores em lote via CSV ou TXT"
            >
              <Upload className="h-3.5 w-3.5 text-[var(--dd-primary)]" />
              Importar TXT / Planilha
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="dd-card p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3 sm:items-center sm:gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedEscola(null);
                    setBuscaProfessor('');
                  }}
                  className={`dd-btn-secondary h-10 w-10 shrink-0 p-0 ${
                    (user?.role === 'GESTOR' || user?.role === 'SECRETARIO') ? 'hidden' : ''
                  }`}
                  aria-label="Voltar para a seleção de escolas"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <div className="min-w-0">
                  <h3 className="text-lg font-semibold text-[var(--dd-ink)]">
                    Professores — {selectedEscola.nome}
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--dd-ink-muted)]">
                    Cadastre o corpo docente, alocações, horários e credenciais de acesso.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 self-start sm:self-center">
                <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-3.5 py-2 text-center">
                  <span className="block text-[11px] font-medium text-[var(--dd-ink-subtle)]">Total</span>
                  <span className="text-lg font-bold dd-tabular text-[var(--dd-ink)]">
                    {professoresDaEscola.length.toString().padStart(2, '0')}
                  </span>
                </div>
                <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--dd-border)] bg-white p-1">
                  <img
                    src={getEscolaLogo(selectedEscola)}
                    alt={`Logo ${selectedEscola.nome}`}
                    className="max-h-full max-w-full object-contain"
                    onError={(e) => {
                      if (!e.currentTarget.src.endsWith('/semed.png')) {
                        e.currentTarget.src = '/semed.png';
                      }
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="dd-card space-y-5 p-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-5">
              <div className="space-y-1.5 lg:col-span-2">
                <label className="block text-xs font-medium text-[var(--dd-ink-muted)]">Nome completo</label>
                <input
                  type="text"
                  value={inlineFormData.nome}
                  onChange={(e) => setInlineFormData({ ...inlineFormData, nome: e.target.value })}
                  placeholder="Nome completo do docente"
                  className="dd-input h-10 text-sm"
                />
              </div>
              <div className="space-y-1.5 lg:col-span-2">
                <label className="block text-xs font-medium text-[var(--dd-ink-muted)]">E-mail (opcional)</label>
                <input
                  type="email"
                  value={inlineFormData.email}
                  onChange={(e) => setInlineFormData({ ...inlineFormData, email: e.target.value })}
                  placeholder="E-mail de acesso"
                  className="dd-input h-10 text-sm"
                />
                <p className="text-[11px] text-[var(--dd-ink-subtle)]">
                  Ao preencher, a conta é criada com senha temporária exibida uma única vez.
                </p>
              </div>
              <div className="space-y-1.5 lg:col-span-1">
                <label className="block text-xs font-medium text-[var(--dd-ink-muted)]">Departamento</label>
                <select
                  value={inlineFormData.departamento}
                  onChange={(e) => setInlineFormData({ ...inlineFormData, departamento: e.target.value })}
                  className="dd-select h-10 text-sm"
                >
                  {DEPARTAMENTOS.map(d => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-[var(--dd-ink-muted)]">Disciplinas</label>
              <div className="flex flex-wrap items-center gap-2">
                {Array.from(new Set([...DISCIPLINAS, ...inlineFormData.disciplinas])).map(disc => {
                  const isSelected = inlineFormData.disciplinas.includes(disc);
                  return (
                    <button
                      key={disc}
                      type="button"
                      onClick={() => toggleDisciplinaInline(disc)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                        isSelected
                          ? 'border-[var(--dd-primary)] bg-[var(--dd-primary-solid)] text-[var(--dd-primary-fg)]'
                          : 'border-[var(--dd-border)] bg-[var(--dd-surface-alt)] text-[var(--dd-ink-muted)] hover:border-[var(--dd-primary)]/40 hover:text-[var(--dd-ink)]'
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${isSelected ? 'bg-current' : 'bg-[var(--dd-primary)]'}`} />
                      {disc}
                    </button>
                  );
                })}

                {showNovaDisciplinaInline ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={novaDisciplinaInline}
                      onChange={(e) => setNovaDisciplinaInline(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddCustomDisciplinaInline(); } }}
                      placeholder="Nova disciplina..."
                      className="dd-input h-8 w-36 rounded-full px-3 text-xs"
                      autoFocus
                    />
                    <button
                      onClick={handleAddCustomDisciplinaInline}
                      type="button"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--dd-primary-solid)] text-[var(--dd-primary-fg)]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => { setShowNovaDisciplinaInline(false); setNovaDisciplinaInline(''); }}
                      type="button"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--dd-surface-alt)] text-[var(--dd-ink-muted)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => setShowNovaDisciplinaInline(true)}
                    type="button"
                    className="inline-flex items-center gap-1 rounded-full border border-dashed border-[var(--dd-border-strong)] bg-[var(--dd-surface)] px-3 py-1 text-xs font-medium text-[var(--dd-ink-muted)] transition-colors hover:border-[var(--dd-primary)] hover:text-[var(--dd-primary)]"
                  >
                    <Plus className="h-3 w-3" />
                    Adicionar disciplina
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-col items-stretch gap-2.5 border-t border-[var(--dd-border)] pt-4 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={handleInlineSubmit}
                className="dd-btn-primary h-10 flex-1 px-5 text-sm"
              >
                Cadastrar professor
              </button>
              <button
                type="button"
                onClick={handleExportProfessores}
                disabled={professoresDaEscola.length === 0}
                className="dd-btn-secondary h-10 gap-2 px-4 text-xs"
                title="Exportar professores desta unidade para CSV"
              >
                <Download className="h-4 w-4 text-[var(--dd-success)]" />
                Exportar CSV
              </button>
              <button
                type="button"
                onClick={() => setIsImportModalOpen(true)}
                className="dd-btn-secondary h-10 gap-2 px-4 text-xs"
                title="Importar professores em lote via CSV ou TXT"
              >
                <Upload className="h-4 w-4 text-[var(--dd-primary)]" />
                Importar TXT / Planilha
              </button>
            </div>
          </div>
        </div>
      )}

      <div>
        {loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="dd-card space-y-4 p-5">
                <Skeleton className="h-12 w-12 rounded-full" />
                <Skeleton className="h-5 w-3/4" />
                <Skeleton className="h-8 w-full rounded-xl" />
              </div>
            ))}
          </div>
        ) : !selectedEscola ? (
          escolasFiltradas.length === 0 ? (
            <EmptyPanel
              icon={<Building2 className="h-5 w-5" />}
              title="Nenhuma escola encontrada"
              description="Ajuste o filtro ou cadastre uma escola para consultar docentes."
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {escolasFiltradas.map((escola) => {
                const count = getProfessorCount(escola.id);
                return (
                  <button
                    type="button"
                    key={escola.id}
                    onClick={() => {
                      setSelectedEscola(escola);
                      setBuscaProfessor('');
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
                        <span className="block text-[11px] font-medium text-[var(--dd-ink-subtle)]">Professores</span>
                        <span className="text-xl font-bold dd-tabular text-[var(--dd-ink)]">{count.toString().padStart(2, '0')}</span>
                      </div>
                      <div className="rounded-lg bg-[var(--dd-surface-alt)] p-2 text-[var(--dd-ink-muted)] transition-colors group-hover:bg-[var(--dd-primary-soft)] group-hover:text-[var(--dd-primary)]">
                        <ChevronRight className="h-4 w-4" />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 gap-4 pb-6 md:grid-cols-2 xl:grid-cols-3">
            {professoresDaEscola.length > 0 ? (
              professoresDaEscola.map((professor) => (
                <div
                  key={professor.id}
                  className="dd-card flex flex-col justify-between p-5"
                >
                  <div>
                    <div className="mb-4 flex items-start gap-3.5">
                      <div className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--dd-primary-soft)] text-base font-bold text-[var(--dd-primary)]">
                        {professor.nome.split(' ').slice(0, 2).map((n: string) => n[0]).join('')}
                        {professor.usuario_id ? (
                          <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-[var(--dd-surface)] bg-[var(--dd-success)] text-white" title="Conta de acesso ativa">
                            <KeyRound className="h-2.5 w-2.5" />
                          </span>
                        ) : (
                          <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-[var(--dd-surface)] bg-[var(--dd-warning)] text-white" title="Acesso pendente">
                            <span className="text-[10px] leading-none font-bold">!</span>
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h5 className="truncate text-sm font-semibold leading-snug text-[var(--dd-ink)]" title={professor.nome}>
                          {professor.nome}
                        </h5>
                        {professor.cpf && (
                          <p className="mt-0.5 font-mono text-xs dd-tabular text-[var(--dd-ink-muted)]">
                            {formatCpfObscured(professor.cpf)}
                          </p>
                        )}
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          <span className="text-xs font-medium text-[var(--dd-ink-subtle)]">
                            {professor.departamento || 'Geral'}
                          </span>
                          <StatusBadge tone={professor.usuario_id ? 'success' : 'warning'}>
                            {professor.usuario_id ? 'Acesso ativo' : 'Sem acesso'}
                          </StatusBadge>
                        </div>
                      </div>
                    </div>

                    <div className="mb-4 flex items-center gap-1 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setProfessorParaAlocar(professor);
                          setIsAlocacoesModalOpen(true);
                        }}
                        className="flex flex-1 justify-center rounded-lg p-2 text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-surface)] hover:text-[var(--dd-primary)]"
                        title="Gerenciar Escolas / Alocações"
                      >
                        <Building2 className="h-4 w-4" />
                      </button>
                      <div className="h-5 w-px bg-[var(--dd-border)]" />
                      <button
                        type="button"
                        onClick={() => {
                          setProfessorParaHorario(professor);
                          setIsScheduleModalOpen(true);
                        }}
                        className="flex flex-1 justify-center rounded-lg p-2 text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-surface)] hover:text-[var(--dd-success)]"
                        title="Horário"
                      >
                        <Calendar className="h-4 w-4" />
                      </button>
                      <div className="h-5 w-px bg-[var(--dd-border)]" />
                      <button
                        type="button"
                        onClick={() => handleGerarOuResetarAcesso(professor)}
                        className={`flex flex-1 justify-center rounded-lg p-2 transition-colors ${
                          professor.usuario_id
                            ? 'text-[var(--dd-success)] hover:bg-[var(--dd-success-soft)]'
                            : 'text-[var(--dd-warning)] hover:bg-[var(--dd-warning-soft)]'
                        }`}
                        title={professor.usuario_id ? 'Redefinir senha de acesso' : 'Criar conta de acesso'}
                      >
                        <KeyRound className="h-4 w-4" />
                      </button>
                      <div className="h-5 w-px bg-[var(--dd-border)]" />
                      <button
                        type="button"
                        onClick={() => handleEditProfessor(professor)}
                        className="flex flex-1 justify-center rounded-lg p-2 text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-surface)] hover:text-[var(--dd-primary)]"
                        title="Editar"
                      >
                        <Edit2 className="h-4 w-4" />
                      </button>
                      <div className="h-5 w-px bg-[var(--dd-border)]" />
                      <button
                        type="button"
                        onClick={() => setProfessorParaExcluir(professor)}
                        className="flex flex-1 justify-center rounded-lg p-2 text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-danger-soft)] hover:text-[var(--dd-danger)]"
                        title="Excluir"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-auto flex items-center justify-between gap-3 border-t border-[var(--dd-border)] pt-3">
                    <div className="flex flex-wrap gap-1.5">
                      {professor.disciplinas?.slice(0, 2).map((d: string) => (
                        <span
                          key={d}
                          className="rounded-md bg-[var(--dd-primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--dd-primary)]"
                        >
                          {d.slice(0, 6)}
                        </span>
                      ))}
                      {(professor.disciplinas && professor.disciplinas.length > 2) && (
                        <span className="text-xs font-medium text-[var(--dd-ink-subtle)]">
                          +{professor.disciplinas.length - 2}
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5 text-xs font-medium dd-tabular text-[var(--dd-ink-muted)]">
                      <Clock className="h-3.5 w-3.5 text-[var(--dd-ink-subtle)]" />
                      <span>
                        {professor.professor_horarios?.filter((h: { escola_id?: string; tipo_grade?: string }) => h.escola_id === selectedEscola.id && (h.tipo_grade || 'REGULAR') === 'REGULAR').length || 0} aulas
                      </span>
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <div className="col-span-full">
                <EmptyPanel
                  icon={<User className="h-5 w-5" />}
                  title="Nenhum professor lotado"
                  description="Cadastre um novo docente no formulário acima ou aloque um professor existente nesta escola."
                />
              </div>
            )}
          </div>
        )}
      </div>

      <NovoProfessorModal
        isOpen={isNovoProfessorModalOpen}
        onClose={() => {
          setIsNovoProfessorModalOpen(false);
          setProfessorParaEditar(null);
        }}
        onSave={handleSaveProfessor}
        professorParaEditar={professorParaEditar}
        editarCpf={!professorParaEditar || user?.role === 'ADMIN'}
      />

      <GerenciarAlocacoesModal
        isOpen={isAlocacoesModalOpen}
        onClose={() => setIsAlocacoesModalOpen(false)}
        professor={professorParaAlocar}
        onAlocacoesChanged={fetchInitialData}
      />

      <ScheduleModal
        isOpen={isScheduleModalOpen}
        onClose={() => {
          setIsScheduleModalOpen(false);
          fetchProfessores();
        }}
        professorId={professorParaHorario?.id}
        escolaId={selectedEscola?.id}
      />

      <ConfirmActionModal
        isOpen={!!professorParaExcluir}
        onClose={() => setProfessorParaExcluir(null)}
        onConfirm={confirmDeleteProfessor}
        title={user?.role === 'ADMIN' ? "Excluir Professor do Sistema" : "Desvincular Professor da Escola"}
        message={
          user?.role === 'ADMIN' ? (
            <>Tem certeza que deseja excluir permanentemente o(a) professor(a) <strong>{professorParaExcluir?.nome}</strong> do sistema? Todas as alocações e horários em todas as escolas serão removidos.</>
          ) : (
            <>Tem certeza que deseja desvincular o(a) professor(a) <strong>{professorParaExcluir?.nome}</strong> da escola <strong>{selectedEscola?.nome}</strong>? As aulas e alocações nesta unidade serão removidas, preservando o cadastro nas demais escolas.</>
          )
        }
      />

      <ImportCsvModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        title={selectedEscola ? `Importação de Professores — ${selectedEscola.nome}` : "Importação de Professores em Lote"}
        subtitle="Importe corpo docente a partir de arquivo Excel (.csv) ou texto tabulado"
        templateFileName={selectedEscola ? `modelo_importacao_professores_${selectedEscola.nome.replace(/\s+/g, '_')}.csv` : "modelo_importacao_professores.csv"}
        templateCsvContent={getProfessoresTemplateCsv()}
        parseFn={parseProfessoresCsv}
        onSave={handleSaveImportProfessores}
        previewColumns={professorPreviewColumns}
        entityNamePlural="professores"
      />

      <Modal
        isOpen={!!credenciaisCriadas}
        onClose={() => {
          setCredenciaisCriadas(null);
          setCopiado(false);
        }}
        title="Conta de acesso criada"
        description="Credenciais de acesso do professor"
        icon={<KeyRound className="h-5 w-5" />}
        size="md"
        footer={
          <div className="flex w-full items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (!credenciaisCriadas) return;
                const texto = `Acesso DC Digital - Professor\nNome: ${credenciaisCriadas.nome}\nE-mail: ${credenciaisCriadas.email}\nSenha: ${credenciaisCriadas.senha}\nLink de Acesso: ${window.location.origin}`;
                navigator.clipboard.writeText(texto);
                setCopiado(true);
                setTimeout(() => setCopiado(false), 2000);
              }}
              className="dd-btn-secondary h-10 flex-1 gap-2 px-4 text-xs"
            >
              {copiado ? (
                <>
                  <Check className="h-4 w-4 text-[var(--dd-success)]" />
                  <span>Copiado!</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  <span>Copiar dados de acesso</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setCredenciaisCriadas(null);
                setCopiado(false);
              }}
              className="dd-btn-primary h-10 px-5 text-xs"
            >
              Fechar
            </button>
          </div>
        }
      >
        {credenciaisCriadas && (
          <div className="space-y-3 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-4">
            <div>
              <span className="block text-xs font-medium text-[var(--dd-ink-subtle)]">Professor</span>
              <span className="text-sm font-semibold text-[var(--dd-ink)]">{credenciaisCriadas.nome}</span>
            </div>
            <div>
              <span className="block text-xs font-medium text-[var(--dd-ink-subtle)]">E-mail de login</span>
              <span className="font-mono text-sm font-medium text-[var(--dd-primary)]">{credenciaisCriadas.email}</span>
            </div>
            <div>
              <span className="block text-xs font-medium text-[var(--dd-ink-subtle)]">Senha temporária</span>
              <span className="mt-1 inline-block rounded-lg border border-[var(--dd-success)]/30 bg-[var(--dd-success-soft)] px-2.5 py-1 font-mono text-sm font-semibold text-[var(--dd-success)]">
                {credenciaisCriadas.senha}
              </span>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        isOpen={!!credenciaisLote}
        onClose={() => {
          setCredenciaisLote(null);
          setCopiado(false);
        }}
        title="Senhas temporárias da importação"
        description="Anote ou copie agora. Cada professor precisará trocar a senha no primeiro acesso."
        icon={<KeyRound className="h-5 w-5" />}
        size="lg"
        footer={
          <div className="flex w-full items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (!credenciaisLote) return;
                const texto = credenciaisLote.map((conta) =>
                  `${conta.nome};${conta.email};${conta.senha}`
                ).join('\n');
                navigator.clipboard.writeText(`Nome;E-mail;Senha temporária\n${texto}`);
                setCopiado(true);
                setTimeout(() => setCopiado(false), 2000);
              }}
              className="dd-btn-secondary h-10 flex-1 gap-2 px-4 text-xs"
            >
              {copiado ? 'Copiado!' : 'Copiar lista'}
            </button>
            <button
              type="button"
              onClick={() => { setCredenciaisLote(null); setCopiado(false); }}
              className="dd-btn-primary h-10 px-5 text-xs"
            >
              Fechar
            </button>
          </div>
        }
      >
        {credenciaisLote && (
          <div className="max-h-64 space-y-2 overflow-auto">
            {credenciaisLote.map((conta) => (
              <div key={conta.email} className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-3 text-sm">
                <div className="font-semibold text-[var(--dd-ink)]">{conta.nome}</div>
                <div className="font-mono text-xs text-[var(--dd-primary)]">{conta.email}</div>
                <div className="font-mono text-xs font-semibold text-[var(--dd-success)]">{conta.senha}</div>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}

