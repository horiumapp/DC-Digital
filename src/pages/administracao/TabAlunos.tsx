import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { BOLETIM_ROLES } from '../../constants/authConstants';
import { supabase } from '../../lib/supabase';
import { Search, Edit2, Trash2, Building2, Users, ChevronRight, ArrowLeft, ArrowRightLeft, KeyRound, Download, Upload, Printer, FileHeart, ScrollText, Send } from 'lucide-react';
import AtestadoMedicoModal from '../../components/AtestadoMedicoModal';
import RemanejarAlunoModal from '../../components/RemanejarAlunoModal';
import TransferirEscolaModal from '../../components/TransferirEscolaModal';
import TransferenciasEscolaModal from '../../components/TransferenciasEscolaModal';
import HistoricoAlunoModal from '../../components/HistoricoAlunoModal';
import NovoAlunoModal from '../../components/NovoAlunoModal';
import ConfirmActionModal from '../../components/ConfirmActionModal';
import ImportCsvModal, { type PreviewColumn } from '../../components/common/ImportCsvModal';
import {
  exportAlunosToCsv,
  getAlunosTemplateCsv,
  parseAlunosCsv,
  downloadCsvFile
} from '../../utils/csvImportExport';
import { formatMatricula, getMatriculaLogin, formatCpfObscured } from '../../utils/formatters';

import { readAllRows } from '../../services/pagination';
import { anexarCpfAlunos, idsPorCpfs } from '../../services/alunoCpfService';
import { useToast } from '../../components/common/Toast';
import { getEscolaLogo } from '../../utils/escolaUtils';
import { gerarSenhaTemporaria } from '../../utils/senhaTemporaria';
import { translateSupabaseError } from '../../utils/supabaseErrors';
import { EmptyPanel, Skeleton, StatusBadge } from '../../components/ui/UIPrimitives';

const ALUNO_EMAIL_DOMAIN = 'aluno.dcdigital.local';

export interface AlunoRow {
  id: string;
  nome: string;
  matricula?: string;
  cpf?: string;
  turma_id: string;
  escola_id?: string;
  data_nascimento?: string;
  sexo?: string;
  raca_cor?: string | null;
  possui_pcd?: boolean | null;
  tipos_pcd?: string[] | null;
  pcd_observacao?: string | null;
  nome_responsavel?: string;
  telefone?: string;
  endereco?: string;
  status?: string;
  turmas?: { nome?: string; turno?: string } | { nome?: string; turno?: string }[] | null;
  escolas?: { nome?: string } | { nome?: string }[] | null;
}

export interface EscolaItem {
  id: string;
  nome: string;
  logo_url?: string;
  alunosCount?: number;
}

export interface TurmaItem {
  id: string;
  nome: string;
  escola_id: string;
  turno?: string;
}

export default function TabAlunos({ redeId }: { redeId?: string } = {}) {
  const { user } = useAuth();
  const { showError, showSuccess, showWarning } = useToast();
  const navigate = useNavigate();
  const [busca, setBusca] = useState('');
  const [isNovoAlunoModalOpen, setIsNovoAlunoModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [alunoParaEditar, setAlunoParaEditar] = useState<AlunoRow | null>(null);
  const [alunoParaExcluir, setAlunoParaExcluir] = useState<AlunoRow | null>(null);
  const [alunoParaRemanejar, setAlunoParaRemanejar] = useState<AlunoRow | null>(null);
  const [alunoParaTransferir, setAlunoParaTransferir] = useState<AlunoRow | null>(null);
  const [isTransferenciasModalOpen, setIsTransferenciasModalOpen] = useState(false);
  const [alunoParaAtestado, setAlunoParaAtestado] = useState<AlunoRow | null>(null);
  const [alunoParaHistorico, setAlunoParaHistorico] = useState<AlunoRow | null>(null);
  const podeLancarAtestado = user?.role === 'ADMIN' || user?.role === 'GESTOR' || user?.role === 'SECRETARIO';
  const podeGerirHistorico = user?.role === 'ADMIN' || user?.role === 'GESTOR' || user?.role === 'SECRETARIO';
  const podeTransferirEscola = user?.role === 'ADMIN' || user?.role === 'GESTOR_SEMEC' || user?.role === 'SECRETARIO';
  const [alunos, setAlunos] = useState<AlunoRow[]>([]);
  const [escolas, setEscolas] = useState<EscolaItem[]>([]);
  const [selectedEscola, setSelectedEscola] = useState<EscolaItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [expandedTurmas, setExpandedTurmas] = useState<Set<string>>(new Set());
  const [todasTurmas, setTodasTurmas] = useState<TurmaItem[]>([]);

  useEffect(() => {
    setSelectedEscola(null);
    fetchInitialData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [redeId]);

  // Carregar turmas e alunos da escola selecionada sob demanda
  useEffect(() => {
    if (selectedEscola) {
      fetchTodasTurmas(selectedEscola.id);
      fetchAlunos(selectedEscola.id);
    } else {
      setAlunos([]);
      setTodasTurmas([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedEscola]);

  async function fetchTodasTurmas(escolaId: string) {
    const { data, error: _error } = await supabase
      .from('turmas')
      .select('id, nome, escola_id, turno')
      .eq('escola_id', escolaId)
      .order('nome');
    
    if (data) setTodasTurmas(data);
  }

  // Auto-selecionar escola se for Gestor ou Secretário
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
    await fetchEscolas();
    setLoading(false);
  }

  async function fetchEscolas() {
    let query = supabase
      .from('escolas')
      .select('id, nome, logo_url')
      .eq('status', 'Ativa')
      .order('nome');
    if (redeId) {
      query = query.eq('rede_id', redeId);
    }
    const { data: escolasData, error } = await query;

    if (error) {
      console.error('Erro ao carregar escolas:', error);
      showError('Não foi possível carregar a lista de escolas.');
      return;
    }

    if (escolasData) {
      // Contar alunos por escola de forma eficiente via RPC no banco, com fallback
      const counts: Record<string, number> = {};
      try {
        const { data: rpcCounts, error: rpcErr } = await supabase.rpc('get_alunos_count_por_escola');
        if (!rpcErr && rpcCounts) {
          rpcCounts.forEach((r: { escola_id: string; total_alunos: number }) => {
            counts[r.escola_id] = Number(r.total_alunos) || 0;
          });
        } else {
          throw rpcErr || new Error('RPC indisponível');
        }
      } catch {
        const { data: countsData } = await supabase
          .from('alunos')
          .select('escola_id');
        countsData?.forEach(a => {
          counts[a.escola_id] = (counts[a.escola_id] || 0) + 1;
        });
      }

      const processed = escolasData.map(e => ({
        ...e,
        alunosCount: counts[e.id] || 0
      }));
      
      setEscolas(processed);
    }
  }

  async function fetchAlunos(escolaId?: string) {
    const targetEscolaId = escolaId || selectedEscola?.id;
    let query = supabase
      .from('alunos')
      .select('id, nome, matricula, turma_id, escola_id, data_nascimento, sexo, raca_cor, possui_pcd, tipos_pcd, pcd_observacao, nome_responsavel, telefone, endereco, status, escolas(nome), turmas(nome, turno)')
      .order('nome');

    if (targetEscolaId) {
      query = query.eq('escola_id', targetEscolaId);
    } else if (user?.role === 'GESTOR' || user?.role === 'SECRETARIO') {
      if (user.escola_id) {
        query = query.eq('escola_id', user.escola_id);
      } else {
        setAlunos([]);
        return;
      }
    }

    try {
      const { data } = await readAllRows<AlunoRow>(query.order('id'));
      if (data) {
        setAlunos(await anexarCpfAlunos(data));
      }
    } catch (error) {
      console.error("Erro ao carregar alunos:", error);
    }
  }

  const handleSaveAluno = async (novoAluno: { escola_id: string; turma_id: string; nome: string; dataNascimento?: string; data_nascimento?: string; cpf?: string; sexo?: string; raca_cor?: string; possui_pcd?: boolean; tipos_pcd?: string[]; pcd_observacao?: string; nomeResponsavel?: string; nome_responsavel?: string; telefone?: string; status?: string; endereco?: string }) => {
    const possuiPcd = Boolean(novoAluno.possui_pcd);
    const alunoData = {
      escola_id: novoAluno.escola_id,
      turma_id: novoAluno.turma_id,
      nome: novoAluno.nome,
      data_nascimento: novoAluno.dataNascimento || novoAluno.data_nascimento,
      cpf: novoAluno.cpf,
      sexo: novoAluno.sexo,
      raca_cor: novoAluno.raca_cor || null,
      possui_pcd: possuiPcd,
      tipos_pcd: possuiPcd && Array.isArray(novoAluno.tipos_pcd) ? novoAluno.tipos_pcd : [],
      pcd_observacao: possuiPcd && novoAluno.pcd_observacao?.trim() ? novoAluno.pcd_observacao.trim() : null,
      nome_responsavel: novoAluno.nomeResponsavel || novoAluno.nome_responsavel,
      telefone: novoAluno.telefone,
      endereco: novoAluno.endereco,
      status: novoAluno.status || 'Ativo'
    };

    if (alunoParaEditar) {
      const { cpf: cpfInformado, ...dadosSemCpf } = alunoData;
      const { error } = await supabase.rpc('atualizar_aluno_com_cpf', {
        p_id: alunoParaEditar.id,
        p_dados: JSON.parse(JSON.stringify(dadosSemCpf)),
        p_cpf: cpfInformado || null,
      });

      if (error) {
        showError(translateSupabaseError(error));
      } else {
        // Ao incluir ou alterar CPF, cria a conta do portal se ela ainda não existia.
        if (novoAluno.cpf) {
          const cpfDigits = getMatriculaLogin(novoAluno.cpf);
          const pseudoEmail = `${cpfDigits}@${ALUNO_EMAIL_DOMAIN}`;
          const cpfAnterior = getMatriculaLogin(alunoParaEditar.cpf || '');
          if (cpfAnterior !== cpfDigits) {
            const senhaTemporaria = gerarSenhaTemporaria();
            const { data: authData, error: authError } = await supabase.functions.invoke('admin-create-user', {
              body: { nome: novoAluno.nome, email: pseudoEmail, senha: senhaTemporaria, cargo: 'ALUNO', escola_id: novoAluno.escola_id },
            });
            if (authError || authData?.error) {
              showWarning(`Dados atualizados, mas a conta do portal não foi criada: ${authData?.error || authError?.message || 'erro desconhecido'}`);
            } else {
              showSuccess(`Conta do portal criada. Senha temporária: ${senhaTemporaria}`);
            }
          } else {
            await supabase.from('usuarios').update({ escola_id: novoAluno.escola_id }).eq('email', pseudoEmail);
          }
        }
        
        fetchAlunos();
        fetchEscolas();
        setAlunoParaEditar(null);
        setIsNovoAlunoModalOpen(false);
        showSuccess("Dados do aluno atualizados com sucesso!");
      }
    } else {
      const { data: newAlunoList, error } = await supabase
        .from('alunos')
        .insert([alunoData])
        .select('id, nome, escola_id');

      if (error) {
        console.error("Erro ao criar aluno:", error);
        showError("Erro ao criar aluno. Verifique se os dados são válidos e tente novamente.");
      } else {
        const newAluno = newAlunoList?.[0];
        
        // Criar conta de acesso para o aluno usando CPF como pseudo-email
        if (newAluno && novoAluno.escola_id && novoAluno.cpf) {
          const cpfDigits = getMatriculaLogin(novoAluno.cpf);
          const pseudoEmail = `${cpfDigits}@${ALUNO_EMAIL_DOMAIN}`;
          
          try {
            // Senha temporária gerada de forma segura para o aluno.
            const senhaTemporaria = gerarSenhaTemporaria();
            const { data: authData, error: authError } = await supabase.functions.invoke('admin-create-user', {
              body: {
                nome: novoAluno.nome,
                email: pseudoEmail,
                senha: senhaTemporaria,
                cargo: 'ALUNO',
                escola_id: novoAluno.escola_id,
              },
            });

            if (authError || authData?.error) {
              const msg = authData?.error || authError?.message || 'Erro desconhecido';
              showWarning(`Aluno cadastrado, mas não foi possível criar a conta de acesso: ${msg}`);
            } else {
              showSuccess(`Aluno ${novoAluno.nome} cadastrado! Matrícula (CPF): ${formatMatricula(newAluno.id, novoAluno.cpf)} | Senha: ${senhaTemporaria}`);
            }
          } catch (err: unknown) {
            console.error("Erro ao criar conta de acesso do aluno:", err);
            showWarning('Aluno cadastrado, mas houve um erro ao criar a conta de acesso.');
          }
        } else if (newAluno) {
          showSuccess(`Aluno ${novoAluno.nome} cadastrado! CPF não informado — a conta de acesso será criada quando o CPF for adicionado.`);
        }

        fetchAlunos();
        fetchEscolas();
        setAlunoParaEditar(null);
        setIsNovoAlunoModalOpen(false);
      }
    }
  };

  const handleResetSenhaAluno = async (aluno: AlunoRow) => {
    if (!aluno.cpf) { showWarning('Cadastre o CPF antes de criar o acesso do aluno.'); return; }
    if (!aluno.escola_id) { showError('Não foi possível identificar a escola do aluno.'); return; }
    const senha = gerarSenhaTemporaria();
    const email = `${getMatriculaLogin(aluno.cpf)}@${ALUNO_EMAIL_DOMAIN}`;
    const { data, error } = await supabase.functions.invoke('admin-create-user', { body: { action: 'reset-student-password', email, senha } });
    if (error || data?.error) {
      let message = data?.error || error?.message || 'Não foi possível redefinir a senha.';
      if (error && 'context' in error && error.context) {
        try { const response = await error.context.json(); message = response?.error || message; } catch { /* usa a mensagem padrão */ }
      }

      // Alunos antigos podem já ter CPF, mas não possuir conta no Auth. Neste caso,
      // a mesma ação de "redefinir" conclui o cadastro da conta de acesso.
      if (message === 'Conta de aluno não encontrada.') {
        const { data: createData, error: createError } = await supabase.functions.invoke('admin-create-user', {
          body: { nome: aluno.nome, email, senha, cargo: 'ALUNO', escola_id: aluno.escola_id },
        });

        if (!createError && !createData?.error) {
          showSuccess(`Conta do portal criada para ${aluno.nome}. Senha temporária: ${senha}. Anote-a agora; ela não será exibida novamente.`);
          return;
        }

        message = createData?.error || createError?.message || 'Não foi possível criar a conta do aluno.';
        if (createError && 'context' in createError && createError.context) {
          try { const response = await createError.context.json(); message = response?.error || message; } catch { /* usa a mensagem padrão */ }
        }
      }
      showError(message);
      return;
    }
    showSuccess(`Nova senha temporária de ${aluno.nome}: ${senha}. Anote-a agora; ela não será exibida novamente.`);
  };
  const handleEditAluno = (aluno: AlunoRow) => {
    setAlunoParaEditar(aluno);
    setIsNovoAlunoModalOpen(true);
  };

  const confirmDeleteAluno = async () => {
    if (alunoParaExcluir) {
      const { error } = await supabase
        .from('alunos')
        .delete()
        .eq('id', alunoParaExcluir.id);

      if (error) {
        showError(translateSupabaseError(error));
      } else {
        let authRemoved = true;
        // Revogar conta Auth correspondente se o aluno tiver CPF
        if (alunoParaExcluir.cpf) {
          const cpfDigits = getMatriculaLogin(alunoParaExcluir.cpf);
          const pseudoEmail = `${cpfDigits}@${ALUNO_EMAIL_DOMAIN}`;
          try {
            const { data: authData, error: authError } = await supabase.functions.invoke('admin-create-user', {
              body: { action: 'delete-user', email: pseudoEmail },
            });
            if (authError || authData?.error) {
              console.warn('Aviso ao remover conta Auth do aluno:', authError || authData?.error);
              authRemoved = false;
              showWarning('Aluno excluído do banco, mas a conta de autenticação requer remoção manual ou não existia.');
            }
          } catch (e) {
            console.warn('Erro ao remover conta Auth do aluno excluído:', e);
            authRemoved = false;
            showWarning('Aluno excluído do banco, mas ocorreu falha ao remover a conta de autenticação.');
          }
        }

        fetchAlunos();
        fetchEscolas();
        setAlunoParaExcluir(null);
        if (authRemoved) {
          showSuccess("Aluno excluído com sucesso!");
        }
      }
    }
  };

  const escolasFiltradas = escolas.filter(e => 
    e.nome.toLowerCase().includes(busca.toLowerCase())
  );

  const getTurmaNome = (turmas?: { nome?: string; turno?: string } | { nome?: string; turno?: string }[] | null) => {
    if (Array.isArray(turmas)) return turmas[0]?.nome || '';
    return turmas?.nome || '';
  };

  const getTurmaTurno = (turmas?: { nome?: string; turno?: string } | { nome?: string; turno?: string }[] | null) => {
    if (Array.isArray(turmas)) return turmas[0]?.turno || 'N/A';
    return turmas?.turno || 'N/A';
  };

  const alunosDaEscola = selectedEscola 
    ? alunos.filter(a => {
        const turmaNome = getTurmaNome(a.turmas);
        return (
          a.escola_id === selectedEscola.id &&
          (a.nome.toLowerCase().includes(busca.toLowerCase()) ||
           (a.cpf && a.cpf.includes(busca)) ||
           (a.nome_responsavel && a.nome_responsavel.toLowerCase().includes(busca.toLowerCase())) ||
           (turmaNome && turmaNome.toLowerCase().includes(busca.toLowerCase())))
        );
      })
    : [];

  // Agrupar alunos por turma e turno
  const alunosAgrupados = alunosDaEscola.reduce((acc: Record<string, { id: string; nome: string; turno: string; alunos: AlunoRow[] }>, a) => {
    const turmaKey = a.turma_id || 'sem-turma';
    if (!acc[turmaKey]) {
      acc[turmaKey] = {
        id: turmaKey,
        nome: getTurmaNome(a.turmas) || 'Sem Turma',
        turno: getTurmaTurno(a.turmas),
        alunos: []
      };
    }
    acc[turmaKey].alunos.push(a);
    return acc;
  }, {});

  const _turmasComAlunos = Object.values(alunosAgrupados).sort((a, b) => {
    if (a.id === 'sem-turma') return 1;
    if (b.id === 'sem-turma') return -1;
    return a.nome.localeCompare(b.nome);
  });

  // Agrupar turmas por turno para o acordeão
  const turnosOrdenados = ['MANHÃ', 'TARDE', 'NOITE', 'INTEGRAL'];
  const turmasPorTurno = todasTurmas.reduce((acc: Record<string, TurmaItem[]>, t) => {
    const turno = t.turno?.toUpperCase() || 'N/A';
    if (!acc[turno]) acc[turno] = [];
    acc[turno].push(t);
    return acc;
  }, {});

  const toggleTurma = (id: string) => {
    const newSet = new Set(expandedTurmas);
    if (newSet.has(id)) {
      newSet.delete(id);
    } else {
      newSet.add(id);
    }
    setExpandedTurmas(newSet);
  };

  const handleExportAlunos = async () => {
    let listToExport = selectedEscola ? alunosDaEscola : alunos;
    if (listToExport.length === 0 && !selectedEscola) {
      const { data } = await supabase
        .from('alunos')
        .select('id, nome, data_nascimento, sexo, raca_cor, nome_responsavel, telefone, endereco, status, escolas(nome), turmas(nome, turno)')
        .order('nome');
      if (data && data.length > 0) {
        listToExport = await anexarCpfAlunos(data as AlunoRow[]);
      }
    }

    if (listToExport.length === 0) {
      showWarning('Nenhum aluno disponível para exportar.');
      return;
    }
    const csvContent = exportAlunosToCsv(listToExport);
    const dateStr = new Date().toISOString().split('T')[0];
    const fileName = selectedEscola
      ? `alunos_${selectedEscola.nome.replace(/\s+/g, '_')}_${dateStr}.csv`
      : `alunos_todos_${dateStr}.csv`;
    downloadCsvFile(csvContent, fileName);
    showSuccess(`Alunos exportados com sucesso (${listToExport.length} registros)!`);
  };

  const handleSaveImportAlunos = async (items: Array<{
    nome: string;
    cpf?: string;
    data_nascimento: string;
    sexo?: string;
    nome_responsavel: string;
    telefone: string;
    endereco: string;
    turma_id?: string;
    escola_id: string;
    status: string;
  }>) => {
    // 1. Extrair CPFs numéricos limpos presentes no arquivo para verificar duplicatas
    const cpfsLimpos = items
      .map(a => a.cpf ? a.cpf.replace(/\D/g, '') : null)
      .filter((c): c is string => typeof c === 'string' && c.length === 11);

    // 2. Consultar se algum desses CPFs já existe no banco de dados para evitar erro 409 (uq_alunos_cpf_limpo)
    const existingAlunosByCpf = cpfsLimpos.length > 0
      ? await idsPorCpfs(cpfsLimpos)
      : new Map<string, string>();

    // 3. Separar entre registros a atualizar e novos a inserir
    const toUpdate: Array<{ id: string; payload: Record<string, unknown> }> = [];
    const toInsert: Array<Record<string, unknown>> = [];
    const seenInsertCpfs = new Set<string>();

    for (const a of items) {
      const cpfLimpo = a.cpf ? a.cpf.replace(/\D/g, '') : null;
      const data = {
        nome: a.nome,
        cpf: a.cpf || null,
        data_nascimento: a.data_nascimento || null,
        sexo: a.sexo || null,
        nome_responsavel: a.nome_responsavel || null,
        telefone: a.telefone || null,
        endereco: a.endereco || null,
        turma_id: a.turma_id || null,
        escola_id: a.escola_id,
        status: a.status || 'Ativo'
      };

      if (cpfLimpo && existingAlunosByCpf.has(cpfLimpo)) {
        // Aluno já cadastrado com este CPF: atualiza a turma, escola e dados cadastrais
        const existingId = existingAlunosByCpf.get(cpfLimpo)!;
        toUpdate.push({ id: existingId, payload: data });
      } else {
        // Aluno novo: evita duplicatas na mesma remessa se o CSV tiver linhas duplicadas
        if (cpfLimpo) {
          if (seenInsertCpfs.has(cpfLimpo)) {
            continue;
          }
          seenInsertCpfs.add(cpfLimpo);
        }
        toInsert.push(data);
      }
    }

    // 4. Executa atualizações dos alunos existentes
    for (const item of toUpdate) {
      const { cpf: cpfImportado, ...resto } = item.payload;
      const { error: updateError } = await supabase
        .from('alunos')
        .update(resto)
        .eq('id', item.id);
      if (!updateError) {
        await supabase.rpc('definir_cpf_aluno', {
          p_id: item.id,
          p_cpf: typeof cpfImportado === 'string' ? cpfImportado : null,
        });
      }

      if (updateError) {
        console.error('Erro ao atualizar aluno existente:', updateError);
      }
    }

    // 5. Executa inserções dos novos alunos
    if (toInsert.length > 0) {
      const { error: insertError } = await supabase
        .from('alunos')
        .insert(toInsert);

      if (insertError) {
        console.error('Erro ao importar novos alunos:', insertError);
        throw new Error(insertError.message || 'Erro ao importar alunos.');
      }
    }

    if (selectedEscola) {
      await fetchAlunos(selectedEscola.id);
    }
    await fetchEscolas();
  };

  const parseAlunos = (text: string) => {
    return parseAlunosCsv(text, todasTurmas, selectedEscola?.id);
  };

  const alunoPreviewColumns: PreviewColumn<{
    nome: string;
    cpf?: string;
    data_nascimento: string;
    sexo?: string;
    nome_responsavel: string;
    telefone: string;
    endereco: string;
    turma_id?: string;
    escola_id: string;
    status: string;
  }>[] = [
    { header: 'Aluno', accessor: (item) => <span className="font-semibold text-[var(--dd-ink)]">{item.nome}</span> },
    { header: 'CPF', accessor: (item) => <span className="font-mono text-xs dd-tabular text-[var(--dd-ink-muted)]">{item.cpf || '—'}</span> },
    { header: 'Nascimento', accessor: (item) => <span className="text-xs dd-tabular text-[var(--dd-ink-muted)]">{item.data_nascimento || '—'}</span> },
    {
      header: 'Turma',
      accessor: (item) => {
        const turma = todasTurmas.find(t => t.id === item.turma_id);
        return <span className="text-xs font-medium text-[var(--dd-ink)]">{turma?.nome || '—'}</span>;
      }
    },
    { header: 'Responsável', accessor: (item) => <span className="text-xs text-[var(--dd-ink-muted)]">{item.nome_responsavel || '—'}</span> },
    {
      header: 'Status',
      accessor: (item) => (
        <StatusBadge tone={item.status === 'Inativo' ? 'danger' : 'success'}>
          {item.status || 'Ativo'}
        </StatusBadge>
      )
    }
  ];

  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="dd-card space-y-4 p-5">
            <Skeleton className="h-10 w-10 rounded-xl" />
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-7 w-1/3" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {!selectedEscola ? (
        <div className="flex flex-col gap-4 border-b border-[var(--dd-border)] pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="text-base font-semibold text-[var(--dd-ink)]">
              Gerenciamento de alunos
            </h3>
            <p className="mt-0.5 text-xs text-[var(--dd-ink-muted)]">
              Selecione uma escola para gerenciar os alunos matriculados e seus vínculos.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-60">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
              <input
                type="text"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Filtrar escolas..."
                className="dd-input h-9 pl-9 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={handleExportAlunos}
              className="dd-btn-secondary h-9 gap-2 px-3.5 text-xs"
              title="Exportar alunos cadastrados para CSV"
            >
              <Download className="h-3.5 w-3.5 text-[var(--dd-success)]" />
              Exportar CSV
            </button>
            <button
              type="button"
              onClick={() => {
                showWarning('Selecione uma escola para realizar a importação de alunos.');
              }}
              className="dd-btn-secondary h-9 gap-2 px-3.5 text-xs"
              title="Importar alunos via CSV ou TXT"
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
                    setBusca('');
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
                    Alunos — {selectedEscola.nome}
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--dd-ink-muted)]">
                    Gerencie matrículas, remanejamentos, atestados e acesso ao portal.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 self-start sm:self-center">
                <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-3.5 py-2 text-center">
                  <span className="block text-[11px] font-medium text-[var(--dd-ink-subtle)]">Total</span>
                  <span className="text-lg font-bold dd-tabular text-[var(--dd-ink)]">
                    {alunosDaEscola.length.toString().padStart(2, '0')}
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

          <div className="dd-card flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="w-full sm:max-w-sm space-y-1">
              <label htmlFor="busca-alunos-escola" className="block text-xs font-medium text-[var(--dd-ink-muted)]">
                Buscar por nome, CPF ou responsável
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
                <input
                  id="busca-alunos-escola"
                  type="text"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Ex: João Silva ou 123.456..."
                  className="dd-input h-10 pl-9 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportAlunos}
                disabled={alunosDaEscola.length === 0}
                className="dd-btn-secondary h-10 gap-2 px-3.5 text-xs"
                title="Exportar alunos desta escola para CSV"
              >
                <Download className="h-4 w-4 text-[var(--dd-success)]" />
                Exportar CSV
              </button>
              <button
                type="button"
                onClick={() => setIsImportModalOpen(true)}
                className="dd-btn-secondary h-10 gap-2 px-3.5 text-xs"
                title="Importar alunos para esta escola via CSV ou TXT"
              >
                <Upload className="h-4 w-4 text-[var(--dd-primary)]" />
                Importar TXT / Planilha
              </button>
              {(user?.role === 'ADMIN' || user?.role === 'GESTOR_SEMEC' || user?.role === 'GESTOR' || user?.role === 'SECRETARIO') && (
                <button
                  type="button"
                  onClick={() => setIsTransferenciasModalOpen(true)}
                  className="dd-btn-secondary h-10 gap-2 px-3.5 text-xs"
                  title="Receber aluno transferido ou consultar histórico de transferências"
                >
                  <ArrowRightLeft className="h-4 w-4 text-[var(--dd-warning)]" />
                  Transferências
                </button>
              )}

              {(user?.role === 'ADMIN' || user?.role === 'GESTOR' || user?.role === 'SECRETARIO') && (
                <button
                  type="button"
                  onClick={() => {
                    setAlunoParaEditar(null);
                    setIsNovoAlunoModalOpen(true);
                  }}
                  className="dd-btn-primary h-10 px-5 text-sm"
                >
                  Adicionar aluno
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <div>
        {!selectedEscola ? (
          escolasFiltradas.length === 0 ? (
            <EmptyPanel
              icon={<Building2 className="h-5 w-5" />}
              title="Nenhuma escola encontrada"
              description="Ajuste o filtro ou cadastre uma escola para consultar estudantes."
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {escolasFiltradas.map((escola) => (
                <button
                  type="button"
                  key={escola.id}
                  onClick={() => {
                    setSelectedEscola(escola);
                    setBusca('');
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
                      <span className="block text-[11px] font-medium text-[var(--dd-ink-subtle)]">Alunos</span>
                      <span className="text-xl font-bold dd-tabular text-[var(--dd-ink)]">
                        {(escola.alunosCount || 0).toString().padStart(2, '0')}
                      </span>
                    </div>
                    <div className="rounded-lg bg-[var(--dd-surface-alt)] p-2 text-[var(--dd-ink-muted)] transition-colors group-hover:bg-[var(--dd-primary-soft)] group-hover:text-[var(--dd-primary)]">
                      <ChevronRight className="h-4 w-4" />
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )
        ) : (
          <div className="space-y-8 pb-8">
            {turnosOrdenados.map((turno) => {
              const turmasDoTurno = turmasPorTurno[turno] || [];
              if (turmasDoTurno.length === 0 && turno !== 'N/A') return null;

              return (
                <div key={turno} className="space-y-4">
                  <div className="flex items-center gap-3">
                    <h4 className="rounded-lg bg-[var(--dd-primary-soft)] px-3 py-1 text-xs font-semibold text-[var(--dd-primary)]">
                      Turno: {turno}
                    </h4>
                    <div className="h-px flex-1 bg-[var(--dd-border)]" />
                  </div>

                  <div className="grid grid-cols-1 gap-3">
                    {turmasDoTurno.map((turma) => {
                      const alunosDaTurma = alunosAgrupados[turma.id]?.alunos || [];
                      const isExpanded = expandedTurmas.has(turma.id);

                      return (
                        <div key={turma.id} className="space-y-2.5">
                          <div
                            onClick={() => toggleTurma(turma.id)}
                            className={`dd-card flex w-full cursor-pointer items-center justify-between gap-3 p-4 transition-colors ${
                              isExpanded
                                ? 'border-[var(--dd-primary)] bg-[var(--dd-surface-elevated)]'
                                : 'hover:border-[var(--dd-border-strong)]'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-3.5">
                              <div
                                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${
                                  isExpanded
                                    ? 'bg-[var(--dd-primary-solid)] text-[var(--dd-primary-fg)]'
                                    : 'bg-[var(--dd-surface-alt)] text-[var(--dd-ink-muted)]'
                                }`}
                              >
                                <Users className="h-5 w-5" />
                              </div>
                              <div className="min-w-0 text-left">
                                <h5 className="truncate text-sm font-semibold text-[var(--dd-ink)]">{turma.nome}</h5>
                                <p className="mt-0.5 text-xs dd-tabular text-[var(--dd-ink-muted)]">
                                  {turno} · {alunosDaTurma.length.toString().padStart(2, '0')} {alunosDaTurma.length === 1 ? 'aluno' : 'alunos'}
                                </p>
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigate(`/relatorio-boletins?turmaId=${turma.id}`);
                                }}
                                className="dd-btn-secondary h-8 gap-1.5 px-3 text-xs"
                                title="Emitir e imprimir boletins desta turma"
                              >
                                <Printer className="h-3.5 w-3.5 text-[var(--dd-primary)]" />
                                <span className="hidden sm:inline">Boletins</span>
                              </button>
                              <div
                                className={`rounded-lg p-1.5 transition-transform duration-200 ${
                                  isExpanded
                                    ? 'rotate-90 bg-[var(--dd-primary-soft)] text-[var(--dd-primary)]'
                                    : 'text-[var(--dd-ink-subtle)]'
                                }`}
                              >
                                <ChevronRight className="h-4 w-4" />
                              </div>
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="dd-table-wrap">
                              <div className="overflow-x-auto">
                                <table className="dd-table w-full text-left">
                                  <thead>
                                    <tr>
                                      <th className="w-14">Nº</th>
                                      <th>Nome</th>
                                      <th>Responsável</th>
                                      <th>Telefone</th>
                                      <th className="text-center">Status</th>
                                      <th className="text-right">Ações</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {alunosDaTurma.length > 0 ? (
                                      alunosDaTurma.map((aluno: AlunoRow, index: number) => (
                                        <tr key={aluno.id}>
                                          <td className="text-xs font-semibold dd-tabular text-[var(--dd-ink-subtle)]">
                                            {(index + 1).toString().padStart(2, '0')}
                                          </td>
                                          <td>
                                            <div className="flex items-center gap-3">
                                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--dd-primary-soft)] text-xs font-semibold text-[var(--dd-primary)]">
                                                {aluno.nome.charAt(0)}
                                              </div>
                                              <div className="min-w-0">
                                                <span className="block max-w-[240px] truncate text-sm font-medium text-[var(--dd-ink)]" title={aluno.nome}>
                                                  {aluno.nome}
                                                </span>
                                                <span className="block text-[11px] dd-tabular text-[var(--dd-ink-subtle)]">
                                                  {/* FIX H4: mascarar CPF na listagem (LGPD) */}
                                                  Matrícula: {aluno.cpf ? formatCpfObscured(aluno.cpf) : 'CPF pendente'}
                                                </span>
                                              </div>
                                            </div>
                                          </td>
                                          <td>
                                            <span className="block max-w-[160px] truncate text-xs text-[var(--dd-ink-muted)]" title={aluno.nome_responsavel}>
                                              {aluno.nome_responsavel || '—'}
                                            </span>
                                          </td>
                                          <td>
                                            <span className="text-xs dd-tabular text-[var(--dd-ink-muted)]">
                                              {aluno.telefone || '—'}
                                            </span>
                                          </td>
                                          <td className="text-center">
                                            <StatusBadge tone={aluno.status === 'Ativo' ? 'success' : 'neutral'}>
                                              {aluno.status || 'Ativo'}
                                            </StatusBadge>
                                          </td>
                                          <td className="text-right">
                                            <div className="flex items-center justify-end gap-1">
                                              {podeLancarAtestado && (
                                                <button
                                                  type="button"
                                                  onClick={() => setAlunoParaAtestado(aluno)}
                                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-warning-soft)] hover:text-[var(--dd-warning)]"
                                                  title="Lançar atestado médico"
                                                >
                                                  <FileHeart className="h-4 w-4" />
                                                </button>
                                              )}
                                              {podeGerirHistorico && (
                                                <button
                                                  type="button"
                                                  onClick={() => setAlunoParaHistorico(aluno)}
                                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-primary-soft)] hover:text-[var(--dd-primary)]"
                                                  title="Histórico escolar"
                                                >
                                                  <ScrollText className="h-4 w-4" />
                                                </button>
                                              )}
                                              {user?.role && (BOLETIM_ROLES as readonly string[]).includes(user.role) && (
                                                <button
                                                  type="button"
                                                  onClick={() => navigate(`/relatorio-boletins?turmaId=${aluno.turma_id}&alunoId=${aluno.id}`)}
                                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-primary-soft)] hover:text-[var(--dd-primary)]"
                                                  title="Imprimir Boletim Escolar"
                                                >
                                                  <Printer className="h-4 w-4" />
                                                </button>
                                              )}
                                              <button
                                                type="button"
                                                onClick={() => handleResetSenhaAluno(aluno)}
                                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-primary-soft)] hover:text-[var(--dd-primary)]"
                                                title="Redefinir senha do portal"
                                              >
                                                <KeyRound className="h-4 w-4" />
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => setAlunoParaRemanejar(aluno)}
                                                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--dd-warning-soft)] px-2 text-xs font-medium text-[var(--dd-warning)] transition-opacity hover:opacity-85"
                                                title="Remanejar aluno para outra turma da mesma escola"
                                              >
                                                <ArrowRightLeft className="h-3.5 w-3.5" />
                                                <span className="hidden xl:inline">Remanejar</span>
                                              </button>
                                              {podeTransferirEscola && (
                                                <button
                                                  type="button"
                                                  onClick={() => setAlunoParaTransferir(aluno)}
                                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-info-soft)] hover:text-[var(--dd-info)]"
                                                  title="Transferir para outra escola"
                                                >
                                                  <Send className="h-3.5 w-3.5" />
                                                </button>
                                              )}
                                              <button
                                                type="button"
                                                onClick={() => handleEditAluno(aluno)}
                                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-primary-soft)] hover:text-[var(--dd-primary)]"
                                                title="Editar"
                                              >
                                                <Edit2 className="h-4 w-4" />
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => setAlunoParaExcluir(aluno)}
                                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-danger-soft)] hover:text-[var(--dd-danger)]"
                                                title="Excluir"
                                              >
                                                <Trash2 className="h-4 w-4" />
                                              </button>
                                            </div>
                                          </td>
                                        </tr>
                                      ))
                                    ) : (
                                      <tr>
                                        <td colSpan={6} className="px-6 py-8 text-center text-sm text-[var(--dd-ink-muted)]">
                                          Nenhum aluno matriculado nesta turma.
                                        </td>
                                      </tr>
                                    )}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {alunosAgrupados['sem-turma'] && (
              <div className="mt-8 space-y-4">
                <div className="flex items-center gap-3">
                  <h4 className="rounded-lg bg-[var(--dd-danger-soft)] px-3 py-1 text-xs font-semibold text-[var(--dd-danger)]">
                    Pendentes: sem vínculo de turma
                  </h4>
                  <div className="h-px flex-1 bg-[var(--dd-border)]" />
                </div>
                <div className="dd-table-wrap border-[var(--dd-danger)]/40">
                  <div className="overflow-x-auto">
                    <table className="dd-table w-full text-left">
                      <thead>
                        <tr>
                          <th className="w-14">Nº</th>
                          <th>Nome</th>
                          <th>Responsável</th>
                          <th>Telefone</th>
                          <th className="text-center">Status</th>
                          <th className="text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody>
                        {alunosAgrupados['sem-turma'].alunos.map((aluno: AlunoRow, index: number) => (
                          <tr key={aluno.id}>
                            <td className="text-xs font-semibold dd-tabular text-[var(--dd-ink-subtle)]">
                              {(index + 1).toString().padStart(2, '0')}
                            </td>
                            <td>
                              <div className="flex items-center gap-3">
                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--dd-danger-soft)] text-xs font-semibold text-[var(--dd-danger)]">
                                  {aluno.nome.charAt(0)}
                                </div>
                                <div className="min-w-0">
                                  <span className="block max-w-[240px] truncate text-sm font-medium text-[var(--dd-ink)]" title={aluno.nome}>
                                    {aluno.nome}
                                  </span>
                                  <span className="block text-[11px] font-medium text-[var(--dd-danger)]">
                                    Sem turma atribuída
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td>
                              <span className="block max-w-[160px] truncate text-xs text-[var(--dd-ink-muted)]" title={aluno.nome_responsavel}>
                                {aluno.nome_responsavel || '—'}
                              </span>
                            </td>
                            <td>
                              <span className="text-xs dd-tabular text-[var(--dd-ink-muted)]">
                                {aluno.telefone || '—'}
                              </span>
                            </td>
                            <td className="text-center">
                              <StatusBadge tone={aluno.status === 'Ativo' ? 'success' : 'neutral'}>
                                {aluno.status || 'Ativo'}
                              </StatusBadge>
                            </td>
                            <td className="text-right">
                              <div className="flex items-center justify-end gap-1">
                                {podeGerirHistorico && (
                                  <button
                                    type="button"
                                    onClick={() => setAlunoParaHistorico(aluno)}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-primary-soft)] hover:text-[var(--dd-primary)]"
                                    title="Histórico escolar"
                                  >
                                    <ScrollText className="h-4 w-4" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleResetSenhaAluno(aluno)}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-primary-soft)] hover:text-[var(--dd-primary)]"
                                  title="Redefinir senha do portal"
                                >
                                  <KeyRound className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setAlunoParaRemanejar(aluno)}
                                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--dd-warning-soft)] px-2 text-xs font-medium text-[var(--dd-warning)] transition-opacity hover:opacity-85"
                                  title="Remanejar aluno"
                                >
                                  <ArrowRightLeft className="h-3.5 w-3.5" />
                                  <span className="hidden xl:inline">Remanejar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleEditAluno(aluno)}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-primary-soft)] hover:text-[var(--dd-primary)]"
                                  title="Editar e atribuir turma"
                                >
                                  <Edit2 className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setAlunoParaExcluir(aluno)}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-danger-soft)] hover:text-[var(--dd-danger)]"
                                  title="Excluir"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <NovoAlunoModal
        isOpen={isNovoAlunoModalOpen}
        onClose={() => {
          setIsNovoAlunoModalOpen(false);
          setAlunoParaEditar(null);
        }}
        onSave={handleSaveAluno}
        alunoParaEditar={alunoParaEditar}
        fixedEscolaId={selectedEscola?.id}
      />

      <RemanejarAlunoModal aluno={alunoParaRemanejar} onClose={() => setAlunoParaRemanejar(null)} onSuccess={() => { fetchAlunos(); fetchEscolas(); }} />
      <TransferirEscolaModal
        aluno={
          alunoParaTransferir
            ? {
                id: alunoParaTransferir.id,
                nome: alunoParaTransferir.nome,
                matricula: alunoParaTransferir.matricula,
                data_nascimento: alunoParaTransferir.data_nascimento,
                escola_nome: selectedEscola?.nome,
                turma_nome: Array.isArray(alunoParaTransferir.turmas)
                  ? alunoParaTransferir.turmas[0]?.nome
                  : alunoParaTransferir.turmas?.nome,
              }
            : null
        }
        onClose={() => setAlunoParaTransferir(null)}
        onSuccess={() => {
          fetchAlunos();
          fetchEscolas();
        }}
      />
      {selectedEscola && (
        <TransferenciasEscolaModal
          isOpen={isTransferenciasModalOpen}
          escola={{ id: selectedEscola.id, nome: selectedEscola.nome }}
          turmas={todasTurmas}
          podeGerirTransferencia={podeTransferirEscola}
          onClose={() => setIsTransferenciasModalOpen(false)}
          onChanged={() => {
            fetchAlunos();
            fetchEscolas();
          }}
        />
      )}
      <AtestadoMedicoModal
        aluno={alunoParaAtestado && selectedEscola ? { id: alunoParaAtestado.id, nome: alunoParaAtestado.nome, escolaId: alunoParaAtestado.escola_id || selectedEscola.id } : null}
        onClose={() => setAlunoParaAtestado(null)}
      />
      <HistoricoAlunoModal
        aluno={alunoParaHistorico}
        onClose={() => setAlunoParaHistorico(null)}
      />

      <ConfirmActionModal
        isOpen={!!alunoParaExcluir}
        onClose={() => setAlunoParaExcluir(null)}
        onConfirm={confirmDeleteAluno}
        title="Excluir Aluno"
        message={
          <>
            Tem certeza que deseja excluir o(a) aluno(a) <strong>{alunoParaExcluir?.nome}</strong>? Esta ação não pode ser desfeita.
          </>
        }
      />

      <ImportCsvModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        title={selectedEscola ? `Importação de Alunos — ${selectedEscola.nome}` : "Importação de Alunos em Lote"}
        subtitle="Importe estudantes a partir de arquivo Excel (.csv) ou texto tabulado"
        templateFileName={selectedEscola ? `modelo_importacao_alunos_${selectedEscola.nome.replace(/\s+/g, '_')}.csv` : "modelo_importacao_alunos.csv"}
        templateCsvContent={getAlunosTemplateCsv()}
        parseFn={parseAlunos}
        onSave={handleSaveImportAlunos}
        previewColumns={alunoPreviewColumns}
        entityNamePlural="alunos"
      />
    </div>
  );
}
