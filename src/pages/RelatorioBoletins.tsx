import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Printer, Download, Users, GraduationCap, ChevronDown, AlertCircle } from 'lucide-react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { APP_CONFIG } from '../config/appConfig';
import { supabase } from '../lib/supabase';
import { db } from '../lib/db';
import { readAllRows } from '../services/pagination';
import { anexarCpfAlunos } from '../services/alunoCpfService';
import { getCachedAlunos } from '../services/offlineStorage';
import { obterHistoricoConsolidadoTurma } from '../services/transferenciasService';
import * as OfflineTurmaService from '../services/turmaServiceOffline';
import BoletimDocumento, { AlunoBoletimData, NotaBoletimItem, FrequenciaBoletimItem } from '../components/boletim/BoletimDocumento';
import { formatMatriculaCpf } from '../utils/formatters';
import { getEscolaLogo, obterEquipeEscolar } from '../utils/escolaUtils';
import {
  coletarEstilosLinkParaClone,
  imprimirComNomeArquivo,
  nomeArquivoRelatorioAluno,
  prepararEstilosNoCloneHtml2Canvas,
} from '../utils/printRelatorio';
import { useToast } from '../components/common/Toast';
import { useTurma } from '../contexts/TurmaContext';
import { useAnoLetivo } from '../contexts/AnoLetivoContext';
import { ADMIN_ROLES } from '../constants/authConstants';
import { EmptyPanel, Skeleton, StatusBadge } from '../components/ui/UIPrimitives';
import { extrairEscolasRelatorio, filtrarTurmasRelatorioPorEscola } from '../utils/relatorioFiltro';
import FiltroEscolaRelatorio from '../components/common/FiltroEscolaRelatorio';

interface TurmaOpcao {
  id: string;
  nome: string;
  turno: string;
  ensino: string;
  escolaId: string;
  escolaNome: string;
}

interface AlunoCompletoBoletim {
  alunoData: AlunoBoletimData;
  notas: NotaBoletimItem[];
  frequencias: FrequenciaBoletimItem[];
}

interface EscolaRow {
  id?: string;
  nome?: string;
  inep?: string;
  diretor?: string;
  distrito?: string;
  secretario?: string;
  logo_url?: string | null;
}

interface TurmaRow {
  id: string;
  nome: string;
  turno?: string;
  ano_letivo?: number | string;
  ensino?: string;
  escola_id?: string;
  escola_nome?: string;
  escolas?: EscolaRow | EscolaRow[] | null;
}

interface AlunoRow {
  id: string;
  nome: string;
  cpf?: string;
  data_nascimento?: string;
  sexo?: string;
  nome_responsavel?: string;
  endereco?: string;
  status?: string;
  matricula?: string;
}

interface NotaRow {
  valor?: number | null;
  aluno_id?: string;
  avaliacao_id?: string | number;
  avaliacoes?: {
    id?: string | number;
    tipo?: string;
    disciplina?: string;
    bimestre?: number | string;
    valor_maximo?: number;
    turma_id?: string;
    parent_id?: string | number | null;
    data?: string;
  } | null;
}

interface FrequenciaRow {
  data?: string;
  disciplina?: string;
  status?: string;
  participacao?: string;
  aluno_id?: string;
}

export default function RelatorioBoletins() {
  const { user } = useAuth();
  const { turmaAtiva } = useTurma();
  const { anoSelecionado } = useAnoLetivo();
  const { showError, showWarning } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const paramTurmaId = searchParams.get('turmaId') || '';
  const paramAlunoId = searchParams.get('alunoId') || '';

  const [turmas, setTurmas] = useState<TurmaOpcao[]>([]);
  const [escolaFiltro, setEscolaFiltro] = useState('');
  const [selectedTurmaId, setSelectedTurmaId] = useState<string>(paramTurmaId);
  const [selectedAlunoId, setSelectedAlunoId] = useState<string>(paramAlunoId); // '' significa "Todos"

  const [loadingTurmas, setLoadingTurmas] = useState(true);
  const [loadingDados, setLoadingDados] = useState(false);
  const [salvandoPdf, setSalvandoPdf] = useState(false);
  const [boletins, setBoletins] = useState<AlunoCompletoBoletim[]>([]);

  useEffect(() => {
    document.body.classList.add('printing-boletins-page');
    return () => {
      document.body.classList.remove('printing-boletins-page');
    };
  }, []);

  // Carregar lista de turmas acessíveis pelo usuário logado
  const carregarTurmas = useCallback(async () => {
    if (!user) return;
    void anoSelecionado;
    setLoadingTurmas(true);
    try {
      const relatorioTurmas = await OfflineTurmaService.fetchTurmasRelatorio(user);
      
      // Eliminar duplicatas de turma (que ocorrem quando há múltiplos componentes)
      const turmasUnicasMap = new Map<string, TurmaOpcao>();
      relatorioTurmas.forEach(t => {
        if (!turmasUnicasMap.has(t.id)) {
          turmasUnicasMap.set(t.id, {
            id: t.id,
            nome: t.nome,
            turno: t.turno,
            ensino: t.ensino,
            escolaId: t.escolaId,
            escolaNome: t.escolaNome || 'Escola'
          });
        }
      });

      const lista = Array.from(turmasUnicasMap.values()).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
      setTurmas(lista);

      // Se houver turma nos params e ela existir na lista, selecionar. Se não, selecionar a primeira
      if (paramTurmaId && lista.some(t => t.id === paramTurmaId)) {
        setSelectedTurmaId(paramTurmaId);
      } else if (lista.length > 0 && !selectedTurmaId) {
        const idAtiva = turmaAtiva ? String(turmaAtiva.id).split('||')[0] : '';
        const daTurmaAtiva = lista.find(t => t.id === idAtiva || t.id.split('||')[0] === idAtiva);
        setSelectedTurmaId(daTurmaAtiva?.id || lista[0].id);
      }
    } catch (err) {
      console.error('Erro ao carregar turmas:', err);
      showError('Não foi possível carregar as turmas para o relatório de boletins.');
    } finally {
      setLoadingTurmas(false);
    }
  }, [user, paramTurmaId, selectedTurmaId, showError, turmaAtiva, anoSelecionado]);

  useEffect(() => {
    setSelectedTurmaId(paramTurmaId || '');
    setBoletins([]);
  }, [anoSelecionado, paramTurmaId]);

  useEffect(() => {
    carregarTurmas();
  }, [carregarTurmas]);

  // Carregar dados de todos os alunos da turma selecionada
  const carregarDadosTurma = useCallback(async (turmaId: string) => {
    if (!turmaId) {
      setBoletins([]);
      return;
    }

    setLoadingDados(true);
    try {
      // 1. Buscar informações da Turma e da Escola
      let turmaInfo: TurmaRow | null = null;
      let escolaInfo: EscolaRow | null = null;

      try {
        const { data: turmaDb } = await supabase
          .from('turmas')
          .select('id, nome, turno, ano_letivo, ensino, escola_id, escolas(id, nome, inep, diretor, distrito, secretario, logo_url)')
          .eq('id', turmaId)
          .maybeSingle();

        if (turmaDb) {
          turmaInfo = turmaDb as unknown as TurmaRow;
          escolaInfo = (Array.isArray(turmaDb.escolas) ? turmaDb.escolas[0] : turmaDb.escolas) as EscolaRow | null;
        }
      } catch (err) {
        console.warn('Erro ao consultar turma online, tentando IndexedDB:', err);
      }

      // Fallback offline para Turma e Escola
      if (!turmaInfo) {
        const localTurma = await db.turmas.get(turmaId);
        if (localTurma) {
          turmaInfo = localTurma;
          escolaInfo = {
            id: localTurma.escola_id,
            nome: localTurma.escola_nome || 'Escola',
            diretor: '',
            secretario: '',
            inep: '',
            logo_url: null,
          };
        }
      }

      const escolaId = turmaInfo?.escola_id || escolaInfo?.id;
      const { diretorNome, secretarioNome } = await obterEquipeEscolar(
        supabase,
        escolaId,
        escolaInfo?.diretor,
        escolaInfo?.secretario
      );

      const logoEscola = getEscolaLogo(escolaInfo);

      // 2. Buscar Alunos da Turma
      let alunosLista: AlunoRow[] = [];
      try {
        const { data: alunosDb } = await readAllRows<AlunoRow>(
          supabase
            .from('alunos')
            .select('id, nome, data_nascimento, sexo, nome_responsavel, endereco, status, matricula')
            .eq('turma_id', turmaId)
            .order('nome')
        );
        if (alunosDb && alunosDb.length > 0) {
          alunosLista = await anexarCpfAlunos(alunosDb);
        }
      } catch {
        // Fallback offline
      }

      if (alunosLista.length === 0) {
        // O cache local guarda nome/CPF/endereço criptografados (AES-GCM); ler a
        // tabela direto imprimiria o texto cifrado no boletim oficial.
        const { alunos: localAlunos } = await getCachedAlunos(turmaId);
        alunosLista = localAlunos.map(a => ({
          id: a.id,
          nome: a.nome || 'Aluno Sem Nome',
          cpf: a.cpf,
          data_nascimento: '',
          status: a.status,
        }));
      }

      if (alunosLista.length === 0) {
        setBoletins([]);
        setLoadingDados(false);
        return;
      }

      const alunoIds = alunosLista.map(a => a.id);

      // 3 & 4. Buscar Notas e Frequências consolidando alunos transferidos no mesmo ano letivo
      let notasLista: NotaRow[] = [];
      let frequenciasLista: FrequenciaRow[] = [];
      let usouConsolidado = false;

      try {
        const consolidadoRpc = await obterHistoricoConsolidadoTurma(turmaId, alunoIds);
        if (consolidadoRpc) {
          notasLista = consolidadoRpc.notas as NotaRow[];
          frequenciasLista = consolidadoRpc.frequencias as FrequenciaRow[];
          usouConsolidado = true;
        }
      } catch (rpcErr) {
        console.warn('Falha ao obter histórico consolidado de transferências:', rpcErr);
      }

      if (!usouConsolidado) {
        try {
          const { data: notasDb } = await readAllRows(
            supabase
              .from('notas')
              .select('valor, aluno_id, avaliacao_id, avaliacoes(id, tipo, disciplina, bimestre, valor_maximo, turma_id, parent_id, data)')
              .in('aluno_id', alunoIds)
          );
          if (notasDb) {
            notasLista = notasDb as unknown as NotaRow[];
          }
        } catch {
          // Fallback offline
        }
      }

      if (notasLista.length === 0) {
        try {
          const localAvs = await db.avaliacoes.where('turma_id').equals(turmaId).toArray();
          const avIds = localAvs
            .map(a => a.id)
            .filter((id): id is string => typeof id === 'string' && id.length > 0);
          if (avIds.length > 0) {
            const alunoIdSet = new Set(alunoIds.map(String));
            const localNotas = (await db.notas.where('avaliacao_id').anyOf(avIds).toArray())
              .filter(n => alunoIdSet.has(String(n.aluno_id)));
            const avMap = new Map(localAvs.map(a => [String(a.id), a]));
            notasLista = localNotas.map(n => ({
              valor: n.valor,
              aluno_id: n.aluno_id,
              avaliacao_id: n.avaliacao_id,
              avaliacoes: avMap.get(String(n.avaliacao_id))
            }));
          }
        } catch (localErr) {
          console.warn('Falha no fallback offline de notas para boletins:', localErr);
        }
      }

      if (!usouConsolidado) {
        try {
          const { data: freqDb } = await readAllRows<FrequenciaRow>(
            supabase
              .from('frequencias')
              .select('data, disciplina, status, participacao, aluno_id')
              .eq('turma_id', turmaId)
          );
          if (freqDb) {
            frequenciasLista = freqDb;
          }
        } catch {
          // Fallback offline
        }
      }

      if (frequenciasLista.length === 0) {
        const localFreqs = await db.frequencias.where('turma_id').equals(turmaId).toArray();
        frequenciasLista = localFreqs;
      }

      // 5. Montar estrutura consolidada para cada aluno da turma
      const consolidado: AlunoCompletoBoletim[] = alunosLista.map((aluno, index) => {
        const notasDoAluno: NotaBoletimItem[] = notasLista
          .filter(n => String(n.aluno_id) === String(aluno.id))
          .map(n => ({
            disciplina: n.avaliacoes?.disciplina || 'N/D',
            tipo: n.avaliacoes?.tipo || 'N/D',
            valor: Number(n.valor) || 0,
            valor_maximo: Number(n.avaliacoes?.valor_maximo) || 10,
            bimestre: String(n.avaliacoes?.bimestre || '1º'),
            avaliacao_id: n.avaliacao_id ?? n.avaliacoes?.id,
            parent_id: n.avaliacoes?.parent_id ?? null,
            data: n.avaliacoes?.data,
          }));

        const frequenciasDoAluno: FrequenciaBoletimItem[] = frequenciasLista
          .filter(f => String(f.aluno_id) === String(aluno.id))
          .map(f => ({
            data: f.data || '',
            disciplina: f.disciplina || 'Geral',
            status: f.status || 'P',
            participacao: f.participacao || 'Presencial'
          }));

        const alunoData: AlunoBoletimData = {
          id: String(aluno.id),
          nome: aluno.nome || 'Aluno Sem Nome',
          escola_nome: escolaInfo?.nome || turmaInfo?.escola_nome || 'Escola Municipal',
          escola_inep: escolaInfo?.inep || '---',
          escola_diretor: diretorNome,
          escola_secretario: secretarioNome,
          escola_endereco: escolaInfo?.distrito || '---',
          turma_nome: turmaInfo?.nome || 'Turma',
          turma_turno: turmaInfo?.turno || 'Manhã',
          turma_ano: String(turmaInfo?.ano_letivo || APP_CONFIG.YEAR),
          matricula: aluno.cpf ? formatMatriculaCpf(aluno.cpf) : (aluno.matricula || '—'),
          data_nascimento: aluno.data_nascimento || '---',
          nome_responsavel: aluno.nome_responsavel || '---',
          endereco: aluno.endereco || '---',
          sexo: aluno.sexo || '---',
          numero_aluno: index + 1,
          ensino_modalidade: turmaInfo?.ensino || 'ENSINO FUNDAMENTAL I (EF1) 1º AO 5º ANO',
          escola_logo_url: logoEscola
        };

        return {
          alunoData,
          notas: notasDoAluno,
          frequencias: frequenciasDoAluno
        };
      });

      setBoletins(consolidado);
    } catch (err) {
      console.error('Erro ao carregar dados dos boletins da turma:', err);
      showError('Ocorreu um erro ao carregar os dados dos alunos para emissão dos boletins.');
    } finally {
      setLoadingDados(false);
    }
  }, [showError]);

  useEffect(() => {
    if (selectedTurmaId) {
      carregarDadosTurma(selectedTurmaId);
    }
  }, [selectedTurmaId, carregarDadosTurma]);

  // Atualizar URL params ao mudar filtros
  const escolasDisponiveis = useMemo(() => extrairEscolasRelatorio(turmas), [turmas]);
  const mostrarFiltroEscola = user?.role === 'ADMIN' || escolasDisponiveis.length > 1;
  const turmasVisiveis = useMemo(
    () => filtrarTurmasRelatorioPorEscola(turmas, escolaFiltro),
    [turmas, escolaFiltro],
  );

  const handleMudarEscola = (novaEscolaId: string) => {
    setEscolaFiltro(novaEscolaId);
    setSelectedAlunoId('');
    setBoletins([]);
    const candidatas = filtrarTurmasRelatorioPorEscola(turmas, novaEscolaId);
    const primeiraId = candidatas[0]?.id || '';
    setSelectedTurmaId(primeiraId);
    setSearchParams(primeiraId ? { turmaId: primeiraId } : {});
  };

  const handleMudarTurma = (novaTurmaId: string) => {
    setSelectedTurmaId(novaTurmaId);
    setSelectedAlunoId('');
    setSearchParams({ turmaId: novaTurmaId });
  };

  const handleMudarAluno = (novoAlunoId: string) => {
    setSelectedAlunoId(novoAlunoId);
    if (novoAlunoId) {
      setSearchParams({ turmaId: selectedTurmaId, alunoId: novoAlunoId });
    } else {
      setSearchParams({ turmaId: selectedTurmaId });
    }
  };

  // Filtrar lista de boletins a exibir com base no dropdown de Aluno
  const boletinsFiltrados = useMemo(() => {
    if (!selectedAlunoId) return boletins;
    return boletins.filter(b => b.alunoData.id === selectedAlunoId);
  }, [boletins, selectedAlunoId]);

  const turmaAtual = useMemo(() => {
    return turmas.find(t => t.id === selectedTurmaId);
  }, [turmas, selectedTurmaId]);

  const nomeArquivoBoletim = useMemo(() => {
    if (boletinsFiltrados.length === 1) {
      return nomeArquivoRelatorioAluno('Boletim', boletinsFiltrados[0].alunoData.nome);
    }
    return nomeArquivoRelatorioAluno('Boletins', turmaAtual?.nome || 'Turma');
  }, [boletinsFiltrados, turmaAtual]);

  const handleImprimir = () => {
    if (boletinsFiltrados.length === 0) {
      showWarning('Nenhum boletim disponível para impressão.');
      return;
    }
    imprimirComNomeArquivo(nomeArquivoBoletim);
  };

  const handleSalvarPdf = async () => {
    if (boletinsFiltrados.length === 0) {
      showWarning('Nenhum boletim disponível para salvar.');
      return;
    }
    const area = document.getElementById('boletim-impressao-area');
    const docs = area ? Array.from(area.querySelectorAll<HTMLElement>('.boletim-doc')) : [];
    if (docs.length === 0) {
      showError('Não foi possível localizar o boletim para gerar o PDF.');
      return;
    }

    setSalvandoPdf(true);
    area?.classList.add('boletim-lote-captura');
    try {
      const html2canvas = (await import('html2canvas-pro')).default;
      const { jsPDF } = await import('jspdf');
      const estilosLink = coletarEstilosLinkParaClone();
      const windowWidth = Math.max(document.documentElement.clientWidth, 1024);
      const pdf = new jsPDF('p', 'mm', 'a4');
      const largura = pdf.internal.pageSize.getWidth();
      const alturaPagina = pdf.internal.pageSize.getHeight();

      for (let i = 0; i < docs.length; i++) {
        if (i > 0) pdf.addPage();
        const docEl = docs[i];
        const canvas = await html2canvas(docEl, {
          scale: 2,
          backgroundColor: '#ffffff',
          useCORS: true,
          logging: false,
          windowWidth,
          onclone: (clonedDoc) => prepararEstilosNoCloneHtml2Canvas(clonedDoc, estilosLink),
        });
        const alturaImagem = (canvas.height * largura) / canvas.width;
        const imagem = canvas.toDataURL('image/jpeg', 0.95);
        let restante = alturaImagem;
        let posicao = 0;
        pdf.addImage(imagem, 'JPEG', 0, posicao, largura, alturaImagem);
        restante -= alturaPagina;
        while (restante > 2) {
          posicao = restante - alturaImagem;
          pdf.addPage();
          pdf.addImage(imagem, 'JPEG', 0, posicao, largura, alturaImagem);
          restante -= alturaPagina;
        }
      }

      pdf.save(`${nomeArquivoBoletim}.pdf`);
    } catch {
      showError('Não foi possível gerar o PDF do boletim.');
    } finally {
      area?.classList.remove('boletim-lote-captura');
      setSalvandoPdf(false);
    }
  };

  // Apenas secretário, gestor e administrador podem visualizar/imprimir boletins escolares oficiais
  if (user && !ADMIN_ROLES.includes(user.role)) {
    return <Navigate to="/turmas" replace />;
  }

  return (
    <div className="space-y-6 pb-12 print:min-h-0 print:bg-white print:p-0">
      <div className="no-print mx-auto max-w-7xl space-y-5 px-4 pt-4 sm:px-6">
        <div className="dd-card space-y-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--dd-border)] pb-4">
            <div>
              <h2 className="text-base font-semibold text-[var(--dd-ink)]">Boletins escolares</h2>
              <p className="mt-0.5 text-xs text-[var(--dd-ink-muted)]">
                Emissão e impressão oficial em folhas A4 individuais ou em lote.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleSalvarPdf()}
                disabled={loadingDados || salvandoPdf || boletinsFiltrados.length === 0}
                className="dd-btn-secondary h-9 gap-2 px-4 text-xs"
                title="Salvar boletins em PDF padronizado"
              >
                <Download className="h-4 w-4 text-[var(--dd-primary)]" />
                <span>{salvandoPdf ? 'Gerando PDF…' : 'Salvar PDF'}</span>
              </button>
              <button
                type="button"
                onClick={handleImprimir}
                disabled={loadingDados || salvandoPdf || boletinsFiltrados.length === 0}
                className="dd-btn-primary h-9 gap-2 px-4 text-xs"
                title="Imprimir boletins visualizados"
              >
                <Printer className="h-4 w-4" />
                <span>
                  Imprimir {boletinsFiltrados.length > 1 ? `turma (${boletinsFiltrados.length})` : 'boletim'}
                </span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-12">
            {mostrarFiltroEscola && (
              <FiltroEscolaRelatorio
                escolas={escolasDisponiveis}
                value={escolaFiltro}
                onChange={handleMudarEscola}
                incluirTodasAtivas={user?.role === 'ADMIN'}
                disabled={loadingTurmas}
                className="md:col-span-4"
                id="filtro-escola-boletins"
              />
            )}

            <div className={`space-y-1.5 ${mostrarFiltroEscola ? 'md:col-span-4' : 'md:col-span-6'}`}>
              <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--dd-ink-muted)]">
                <Users className="h-4 w-4 text-[var(--dd-primary)]" />
                Turma da escola
              </label>
              <div className="relative">
                <select
                  value={selectedTurmaId}
                  onChange={(e) => handleMudarTurma(e.target.value)}
                  disabled={loadingTurmas || turmasVisiveis.length === 0}
                  className="dd-select appearance-none h-10 pr-10 text-sm font-medium"
                >
                  {turmasVisiveis.length === 0 ? (
                    <option value="">Nenhuma turma disponível</option>
                  ) : (
                    turmasVisiveis.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nome} — {t.turno}{!escolaFiltro && mostrarFiltroEscola ? ` (${t.escolaNome})` : ''}
                      </option>
                    ))
                  )}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" aria-hidden="true" />
              </div>
            </div>

            <div className={`space-y-1.5 ${mostrarFiltroEscola ? 'md:col-span-4' : 'md:col-span-6'}`}>
              <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--dd-ink-muted)]">
                <GraduationCap className="h-4 w-4 text-[var(--dd-success)]" />
                Estudante / emissão
              </label>
              <div className="relative">
                <select
                  value={selectedAlunoId}
                  onChange={(e) => handleMudarAluno(e.target.value)}
                  disabled={loadingDados || boletins.length === 0}
                  className="dd-select appearance-none h-10 pr-10 text-sm font-medium"
                >
                  <option value="">
                    Turma completa em lote (Todos os {boletins.length} alunos)
                  </option>
                  {boletins.map((b) => (
                    <option key={b.alunoData.id} value={b.alunoData.id}>
                      Nº {b.alunoData.numero_aluno.toString().padStart(2, '0')} — {b.alunoData.nome}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" aria-hidden="true" />
              </div>
            </div>
          </div>

          {turmaAtual && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--dd-border)] pt-3 text-xs text-[var(--dd-ink-muted)]">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone="primary">Turma: {turmaAtual.nome}</StatusBadge>
                <StatusBadge tone="neutral">Turno: {turmaAtual.turno}</StatusBadge>
                <StatusBadge tone="success">
                  Total: {boletins.length} estudante(s)
                </StatusBadge>
              </div>
              <p className="text-xs text-[var(--dd-ink-subtle)]">
                {selectedAlunoId
                  ? 'Visualizando boletim individual selecionado.'
                  : 'Ao imprimir a turma completa, cada boletim sai em sua própria folha A4.'}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Conteúdo Principal / Visualização dos Boletins */}
      <main className="mx-auto max-w-7xl px-4 sm:px-6 print:m-0 print:max-w-none print:p-0">
        {loadingDados ? (
          <div className="dd-card no-print space-y-4 p-8">
            <Skeleton className="h-6 w-1/3" />
            <Skeleton className="h-72 w-full rounded-xl" />
          </div>
        ) : boletinsFiltrados.length === 0 ? (
          <div className="no-print">
            <EmptyPanel
              icon={<AlertCircle className="h-5 w-5" />}
              title="Nenhum aluno encontrado para esta turma"
              description="Verifique se os alunos já foram matriculados nesta turma."
            />
          </div>
        ) : (
          <div className="overflow-x-auto pb-4 print:overflow-visible print:pb-0">
            <div id="boletim-impressao-area" className="min-w-fit space-y-8 print:space-y-0">
              {boletinsFiltrados.map((item, index) => {
                const isLast = index === boletinsFiltrados.length - 1;
                return (
                  <div key={item.alunoData.id} className="boletim-wrapper relative">
                    <div className="no-print mx-auto mb-2 flex max-w-[21cm] items-center justify-between px-2 text-xs font-medium text-[var(--dd-ink-muted)]">
                      <span className="dd-tabular">Aluno {index + 1} de {boletinsFiltrados.length}</span>
                      <span className="font-semibold text-[var(--dd-primary)]">{item.alunoData.nome}</span>
                    </div>

                    <BoletimDocumento
                      alunoData={item.alunoData}
                      notas={item.notas}
                      frequencias={item.frequencias}
                      pageBreak={boletinsFiltrados.length > 1 && !isLast}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>

      {/* Regras CSS de Impressão e Captura PDF */}
      <style dangerouslySetInnerHTML={{ __html: `
        .boletim-lote-captura .boletim-doc {
          display: flex !important;
          flex-direction: column !important;
          min-height: 295mm !important;
          box-sizing: border-box !important;
          width: 210mm !important;
          max-width: 210mm !important;
        }
        .boletim-lote-captura .boletim-doc .aluno-doc-assinaturas {
          margin-top: auto !important;
          padding-top: 20px;
        }
        @media print {
          @page {
            size: A4 portrait;
            margin: 10mm;
          }
          html, body {
            background: white !important;
            height: auto !important;
            overflow: visible !important;
            margin: 0 !important;
            padding: 0 !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          #boletim-impressao-area {
            position: static !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            display: block !important;
          }
          .no-print {
            display: none !important;
          }
          .boletim-wrapper {
            display: block !important;
            break-inside: avoid !important;
            page-break-inside: avoid !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          .boletim-wrapper:not(:last-child) {
            break-after: page !important;
            page-break-after: always !important;
          }
          .boletim-page {
            display: flex !important;
            flex-direction: column !important;
            min-height: 273mm !important;
            page-break-after: always !important;
            break-after: page !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            box-shadow: none !important;
            border: none !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          #boletim-impressao-area > div:last-child,
          #boletim-impressao-area > div:last-child .boletim-page {
            page-break-after: auto !important;
            break-after: auto !important;
          }
        }
      `}} />
    </div>
  );
}
