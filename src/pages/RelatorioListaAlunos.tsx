import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, ChevronDown, Printer, Users } from 'lucide-react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { APP_CONFIG } from '../config/appConfig';
import { ADMIN_ROLES } from '../constants/authConstants';
import { supabase } from '../lib/supabase';
import { readAllRows } from '../services/pagination';
import { getCachedAlunos } from '../services/offlineStorage';
import * as OfflineTurmaService from '../services/turmaServiceOffline';
import { getEscolaLogo } from '../utils/escolaUtils';
import {
  deduplicarTurmasRelatorio,
  extrairEscolasTurmas,
  filtrarTurmasPorEscola,
  filtrarTurmasPorTurno,
  formatarCodigoAluno,
  formatarDataNascimentoLista,
  formatarNumeroLista,
  linhasEmBrancoLista,
  mapearSituacaoAluno,
  textoCampoOpcional,
  turmaPermitida,
  type AlunoListaRelatorio,
  type EscolaListaAlunosInfo,
  type TurmaListaAlunos,
} from '../utils/relatorioListaAlunos';
import { useToast } from '../components/common/Toast';
import { EmptyPanel, Skeleton, StatusBadge, TableSkeleton } from '../components/ui/UIPrimitives';

function dataEmissaoHoje(): string {
  return new Date().toLocaleDateString('pt-BR');
}

export default function RelatorioListaAlunos() {
  const { user } = useAuth();
  const { showError, showWarning } = useToast();

  const [turmas, setTurmas] = useState<TurmaListaAlunos[]>([]);
  const [escolaFiltro, setEscolaFiltro] = useState('');
  const [turnoFiltro, setTurnoFiltro] = useState('');
  const [selectedTurmaId, setSelectedTurmaId] = useState('');
  const [loadingTurmas, setLoadingTurmas] = useState(true);
  const [loadingAlunos, setLoadingAlunos] = useState(false);
  const [erroTurmas, setErroTurmas] = useState<string | null>(null);
  const [erroAlunos, setErroAlunos] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [alunos, setAlunos] = useState<AlunoListaRelatorio[]>([]);
  const [escolaInfo, setEscolaInfo] = useState<EscolaListaAlunosInfo | null>(null);
  const [dataEmissao, setDataEmissao] = useState(dataEmissaoHoje);

  const escolasDisponiveis = useMemo(() => extrairEscolasTurmas(turmas), [turmas]);
  const mostrarFiltroEscola = user?.role === 'ADMIN' || escolasDisponiveis.length > 1;

  const turmasDaEscola = useMemo(
    () => filtrarTurmasPorEscola(turmas, escolaFiltro),
    [turmas, escolaFiltro]
  );

  const turnosDisponiveis = useMemo(() => {
    const set = new Set<string>();
    turmasDaEscola.forEach((t) => {
      if (t.turno?.trim()) set.add(t.turno.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [turmasDaEscola]);

  const turmasFiltradas = useMemo(
    () => filtrarTurmasPorTurno(turmasDaEscola, turnoFiltro),
    [turmasDaEscola, turnoFiltro]
  );

  const turmaSelecionada = useMemo(
    () => turmaPermitida(turmas, selectedTurmaId),
    [turmas, selectedTurmaId]
  );

  const carregarTurmas = useCallback(async () => {
    if (!user) return;
    setLoadingTurmas(true);
    setErroTurmas(null);
    try {
      const relatorioTurmas = await OfflineTurmaService.fetchTurmasRelatorio(user);
      const lista = deduplicarTurmasRelatorio(relatorioTurmas);
      setTurmas(lista);

      const turnosUnicos = [...new Set(lista.map((t) => t.turno?.trim()).filter(Boolean))] as string[];
      if (turnosUnicos.length === 1) {
        setTurnoFiltro(turnosUnicos[0]);
      }

      if (lista.length === 1) {
        setSelectedTurmaId(lista[0].id);
      }
    } catch (err) {
      console.error('Erro ao carregar turmas para lista de alunos:', err);
      setErroTurmas('Não foi possível carregar as turmas. Verifique sua conexão e tente novamente.');
      showError('Não foi possível carregar as turmas.');
    } finally {
      setLoadingTurmas(false);
    }
  }, [user, showError]);

  useEffect(() => {
    if (user && ADMIN_ROLES.includes(user.role)) {
      carregarTurmas();
    }
  }, [user, carregarTurmas]);

  useEffect(() => {
    if (turnoFiltro && !turnosDisponiveis.includes(turnoFiltro)) {
      setTurnoFiltro('');
    }
  }, [turnoFiltro, turnosDisponiveis]);

  useEffect(() => {
    if (!selectedTurmaId) return;
    if (!turmasFiltradas.some((t) => t.id === selectedTurmaId)) {
      setSelectedTurmaId('');
      setAlunos([]);
      setEscolaInfo(null);
      setHasSearched(false);
      setErroAlunos(null);
    }
  }, [escolaFiltro, turnoFiltro, turmasFiltradas, selectedTurmaId]);

  const handleExibir = async () => {
    const turma = turmaPermitida(turmas, selectedTurmaId);
    if (!turma) {
      showWarning('Selecione uma turma válida para consultar a lista.');
      return;
    }

    if (
      (user?.role === 'SECRETARIO' || user?.role === 'GESTOR') &&
      user.escola_id &&
      turma.escolaId !== user.escola_id
    ) {
      showError('Você não tem permissão para consultar alunos de outra escola.');
      return;
    }

    setLoadingAlunos(true);
    setHasSearched(true);
    setErroAlunos(null);
    setAlunos([]);
    setEscolaInfo(null);
    setDataEmissao(dataEmissaoHoje());

    try {
      let escola: EscolaListaAlunosInfo | null = null;

      try {
        const { data: escolaDb } = await supabase
          .from('escolas')
          .select('id, nome, inep, distrito, logo_url')
          .eq('id', turma.escolaId)
          .maybeSingle();
        if (escolaDb) {
          escola = escolaDb as EscolaListaAlunosInfo;
        }
      } catch (err) {
        console.warn('Falha ao carregar escola online:', err);
      }

      if (!escola) {
        escola = {
          id: turma.escolaId,
          nome: turma.escolaNome,
          inep: '',
          distrito: '',
        };
      }
      setEscolaInfo(escola);

      let lista: AlunoListaRelatorio[] = [];
      try {
        const { data: alunosDb, error } = await readAllRows<AlunoListaRelatorio>(
          supabase
            .from('alunos')
            .select('id, nome, matricula, data_nascimento, status')
            .eq('turma_id', turma.id)
            .order('nome')
            .order('id')
        );
        if (error) throw error;
        lista = alunosDb || [];
      } catch (err) {
        console.warn('Falha ao carregar alunos online, tentando cache local:', err);
        const { alunos: localAlunos, decryptionFailed } = await getCachedAlunos(turma.id);
        if (decryptionFailed) {
          setErroAlunos(
            'Os dados locais desta turma estão protegidos e não puderam ser lidos. Reconecte à internet para atualizar a lista.'
          );
          showError('Erro ao carregar a lista de alunos.');
          return;
        }
        if (!navigator.onLine && localAlunos.length === 0) {
          setErroAlunos(
            'Você está offline e ainda não há dados desta turma salvos neste dispositivo. Conecte-se à internet e tente novamente.'
          );
          showError('Erro ao carregar a lista de alunos.');
          return;
        }
        lista = localAlunos.map((a) => ({
          id: a.id,
          nome: a.nome || 'Aluno sem nome',
          matricula: null,
          data_nascimento: null,
          status: a.status || 'Ativo',
        }));
      }

      const ordenados = [...lista].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
      setAlunos(ordenados);
    } catch (err) {
      console.error('Erro ao buscar alunos da turma:', err);
      setErroAlunos('Não foi possível carregar os alunos desta turma. Tente novamente.');
      showError('Erro ao carregar a lista de alunos.');
    } finally {
      setLoadingAlunos(false);
    }
  };

  const handleImprimir = () => {
    if (!turmaSelecionada) {
      showWarning('Selecione uma turma antes de imprimir.');
      return;
    }
    if (!hasSearched) {
      showWarning('Exiba a lista antes de imprimir.');
      return;
    }
    if (alunos.length === 0) {
      showWarning('Não há alunos para imprimir nesta turma.');
      return;
    }

    const relatorio = document.getElementById('printable-relatorio');
    const appRoot = document.getElementById('root');
    if (!relatorio) {
      window.print();
      return;
    }

    // Move o relatório para o body e esconde o app: evita página em branco
    // causada pelo layout invisível que ainda ocupava altura no DOM.
    const marcador = document.createComment('lista-alunos-print-marker');
    const paiOriginal = relatorio.parentNode;
    paiOriginal?.insertBefore(marcador, relatorio);
    document.body.appendChild(relatorio);
    relatorio.setAttribute('data-printing', 'true');
    relatorio.style.display = 'block';
    if (appRoot) appRoot.style.display = 'none';
    document.body.classList.add('printing-lista-alunos');

    const restaurar = () => {
      document.body.classList.remove('printing-lista-alunos');
      if (appRoot) appRoot.style.display = '';
      relatorio.style.display = 'none';
      relatorio.removeAttribute('data-printing');
      if (marcador.parentNode) {
        marcador.parentNode.insertBefore(relatorio, marcador);
        marcador.remove();
      }
      window.removeEventListener('afterprint', restaurar);
    };

    window.addEventListener('afterprint', restaurar);
    window.print();
    // Fallback para navegadores que não disparam afterprint de forma confiável
    window.setTimeout(() => {
      if (document.body.classList.contains('printing-lista-alunos')) {
        restaurar();
      }
    }, 1000);
  };

  const escolaNome = textoCampoOpcional(escolaInfo?.nome) || turmaSelecionada?.escolaNome || 'Escola';
  const enderecoEscola = textoCampoOpcional(escolaInfo?.distrito);
  const inepEscola = textoCampoOpcional(escolaInfo?.inep);
  const logoEscola = getEscolaLogo({
    nome: escolaNome,
    logo_url: escolaInfo?.logo_url,
  });
  const linhasVazias = linhasEmBrancoLista(alunos.length);
  const codigoTurma = turmaSelecionada?.numero || turmaSelecionada?.nome || '—';

  if (user && !ADMIN_ROLES.includes(user.role)) {
    return <Navigate to="/turmas" replace />;
  }

  return (
    <div className="mx-auto max-w-[1200px] space-y-6 p-4 sm:p-6">
      <div className="no-print space-y-6">
        <div className="dd-card p-5 sm:p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--dd-border)] pb-4">
            <div className="flex items-center gap-3">
              <div>
                <h2 className="text-base font-semibold text-[var(--dd-ink)]">Lista de alunos</h2>
                <p className="text-xs text-[var(--dd-ink-muted)]">Consulta e impressão da relação de alunos por turma e turno.</p>
              </div>
              <StatusBadge tone="success">Ano: {APP_CONFIG.YEAR}</StatusBadge>
            </div>
            <button
              type="button"
              onClick={handleImprimir}
              disabled={loadingAlunos || !hasSearched || alunos.length === 0}
              className="dd-btn-secondary h-9 gap-2 px-4 text-xs"
            >
              <Printer className="h-4 w-4 text-[var(--dd-primary)]" aria-hidden="true" />
              Imprimir / Salvar PDF
            </button>
          </div>

          {loadingTurmas ? (
            <div className="space-y-3" role="status">
              <Skeleton className="h-10 w-full rounded-xl" />
            </div>
          ) : erroTurmas ? (
            <div className="rounded-xl border border-[var(--dd-danger)]/30 bg-[var(--dd-danger-soft)] px-4 py-3 text-sm text-[var(--dd-danger)]" role="alert">
              {erroTurmas}
              <button type="button" onClick={carregarTurmas} className="ml-2 font-semibold underline">
                Tentar novamente
              </button>
            </div>
          ) : turmas.length === 0 ? (
            <EmptyPanel
              icon={<Users className="h-5 w-5" />}
              title="Nenhuma turma encontrada"
              description="Verifique se há turmas cadastradas no ano letivo atual."
            />
          ) : (
            <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-12">
              {mostrarFiltroEscola && (
                <div className="md:col-span-4">
                  <label htmlFor="filtro-escola" className="mb-1.5 block text-xs font-medium text-[var(--dd-ink-muted)]">
                    Escola
                  </label>
                  <div className="relative">
                    <Building2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" aria-hidden="true" />
                    <select
                      id="filtro-escola"
                      value={escolaFiltro}
                      onChange={(e) => {
                        setEscolaFiltro(e.target.value);
                        setHasSearched(false);
                        setAlunos([]);
                        setEscolaInfo(null);
                        setErroAlunos(null);
                      }}
                      className="dd-select appearance-none h-10 pl-9 pr-9 text-sm font-medium"
                    >
                      <option value="">Todas as escolas</option>
                      {escolasDisponiveis.map((esc) => (
                        <option key={esc.id} value={esc.id}>{esc.nome}</option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" aria-hidden="true" />
                  </div>
                </div>
              )}

              {turnosDisponiveis.length > 0 && (
                <div className={mostrarFiltroEscola ? 'md:col-span-2' : 'md:col-span-3'}>
                  <label htmlFor="filtro-turno" className="mb-1.5 block text-xs font-medium text-[var(--dd-ink-muted)]">
                    Turno
                  </label>
                  <div className="relative">
                    <select
                      id="filtro-turno"
                      value={turnoFiltro}
                      onChange={(e) => setTurnoFiltro(e.target.value)}
                      className="dd-select appearance-none h-10 pr-9 text-sm font-medium"
                    >
                      <option value="">Todos os turnos</option>
                      {turnosDisponiveis.map((turno) => (
                        <option key={turno} value={turno}>{turno}</option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" aria-hidden="true" />
                  </div>
                </div>
              )}

              <div
                className={
                  mostrarFiltroEscola
                    ? (turnosDisponiveis.length > 0 ? 'md:col-span-4' : 'md:col-span-6')
                    : (turnosDisponiveis.length > 0 ? 'md:col-span-6' : 'md:col-span-9')
                }
              >
                <label htmlFor="filtro-turma" className="mb-1.5 block text-xs font-medium text-[var(--dd-ink-muted)]">
                  Turma
                </label>
                <div className="relative">
                  <Users className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" aria-hidden="true" />
                  <select
                    id="filtro-turma"
                    value={selectedTurmaId}
                    onChange={(e) => {
                      setSelectedTurmaId(e.target.value);
                      setHasSearched(false);
                      setAlunos([]);
                      setEscolaInfo(null);
                      setErroAlunos(null);
                    }}
                    className="dd-select appearance-none h-10 pl-9 pr-9 text-sm font-medium"
                  >
                    <option value="">Selecione a turma</option>
                    {turmasFiltradas.map((turma) => (
                      <option key={turma.id} value={turma.id}>
                        {turma.nome}
                        {turma.turno ? ` — ${turma.turno}` : ''}
                        {!escolaFiltro && mostrarFiltroEscola ? ` · ${turma.escolaNome}` : ''}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" aria-hidden="true" />
                </div>
                {turnoFiltro && turmasFiltradas.length === 0 && (
                  <p className="mt-1.5 text-xs text-[var(--dd-warning)]">Nenhuma turma neste turno.</p>
                )}
              </div>

              <div className={mostrarFiltroEscola ? 'md:col-span-2' : 'md:col-span-3'}>
                <button
                  type="button"
                  onClick={handleExibir}
                  disabled={!selectedTurmaId || loadingAlunos}
                  className="dd-btn-primary h-10 w-full px-4 text-sm"
                >
                  {loadingAlunos ? 'Carregando...' : 'Exibir lista'}
                </button>
              </div>
            </div>
          )}
        </div>

        {hasSearched && (
          <div className="dd-card overflow-hidden">
            {loadingAlunos ? (
              <div className="p-5" role="status">
                <TableSkeleton rows={6} cols={5} />
              </div>
            ) : erroAlunos ? (
              <div className="px-6 py-8 text-sm text-[var(--dd-danger)]" role="alert">
                {erroAlunos}
              </div>
            ) : !turmaSelecionada ? (
              <div className="px-6 py-8 text-sm text-[var(--dd-warning)]" role="alert">
                A turma selecionada não está disponível para a sua conta.
              </div>
            ) : (
              <>
                <div className="border-b border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-5 py-4">
                  <p className="text-xs font-medium text-[var(--dd-ink-subtle)]">Escola</p>
                  <p className="text-base font-semibold text-[var(--dd-ink)]">{escolaNome}</p>
                  <div className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <span className="text-[var(--dd-ink-subtle)]">Turma: </span>
                      <span className="font-semibold text-[var(--dd-ink)]">{turmaSelecionada.nome}</span>
                    </div>
                    <div>
                      <span className="text-[var(--dd-ink-subtle)]">Turno: </span>
                      <span className="font-semibold text-[var(--dd-ink)]">{turmaSelecionada.turno || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[var(--dd-ink-subtle)]">Ensino: </span>
                      <span className="font-semibold text-[var(--dd-ink)]">{turmaSelecionada.ensino || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[var(--dd-ink-subtle)]">Fase: </span>
                      <span className="font-semibold text-[var(--dd-ink)]">{turmaSelecionada.fase || '—'}</span>
                    </div>
                  </div>
                  <p className="mt-3 text-xs font-semibold dd-tabular text-[var(--dd-primary)]">
                    {alunos.length} {alunos.length === 1 ? 'aluno encontrado' : 'alunos encontrados'}
                  </p>
                </div>

                {alunos.length === 0 ? (
                  <div className="p-6" role="status">
                    <EmptyPanel
                      icon={<Users className="h-5 w-5" />}
                      title="Nenhum aluno encontrado nesta turma"
                    />
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="dd-table w-full text-left">
                      <thead>
                        <tr>
                          <th scope="col" className="w-16">Nº</th>
                          <th scope="col">Código</th>
                          <th scope="col">Nome do aluno</th>
                          <th scope="col">Nascimento</th>
                          <th scope="col">Situação</th>
                        </tr>
                      </thead>
                      <tbody>
                        {alunos.map((aluno, index) => (
                          <tr key={aluno.id}>
                            <td className="font-semibold dd-tabular text-[var(--dd-ink-subtle)]">
                              {formatarNumeroLista(index + 1)}
                            </td>
                            <td className="font-mono text-xs font-medium dd-tabular text-[var(--dd-ink-muted)]">
                              {formatarCodigoAluno(aluno.matricula)}
                            </td>
                            <td className="font-semibold uppercase text-[var(--dd-ink)]">
                              {aluno.nome}
                            </td>
                            <td className="text-xs dd-tabular text-[var(--dd-ink-muted)]">
                              {formatarDataNascimentoLista(aluno.data_nascimento)}
                            </td>
                            <td>
                              <StatusBadge tone="neutral">
                                {mapearSituacaoAluno(aluno.status)}
                              </StatusBadge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {turmaSelecionada && hasSearched && alunos.length > 0 && (
        <div id="printable-relatorio" aria-hidden="true" style={{ display: 'none' }}>
          <style dangerouslySetInnerHTML={{ __html: `
            @media print {
              @page { margin: 12mm 10mm; size: A4 portrait; }
              html, body {
                background: white !important;
                margin: 0 !important;
                padding: 0 !important;
                height: auto !important;
                overflow: visible !important;
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
              }
              body.printing-lista-alunos #root {
                display: none !important;
              }
              body.printing-lista-alunos > #printable-relatorio,
              #printable-relatorio[data-printing='true'] {
                display: block !important;
                position: static !important;
                width: 100% !important;
                height: auto !important;
                margin: 0 !important;
                padding: 0 !important;
                background: white !important;
              }
              #printable-relatorio thead {
                display: table-header-group;
              }
              #printable-relatorio tfoot {
                display: table-footer-group;
              }
              #printable-relatorio .content-table tr {
                break-inside: avoid;
                page-break-inside: avoid;
              }
              #printable-relatorio table.print-layout-table {
                width: 100% !important;
                height: 269mm !important;
                border: none !important;
                border-collapse: collapse !important;
                table-layout: auto !important;
                margin: 0 !important;
              }
              #printable-relatorio table.print-layout-table > tbody > tr > td.print-layout-cell,
              #printable-relatorio table.print-layout-table > tfoot > tr > td.print-footer-space {
                border: none !important;
                padding: 0 !important;
                background: transparent !important;
              }
              #printable-relatorio table.print-layout-table > tbody > tr > td.print-layout-cell {
                vertical-align: top !important;
              }
              #printable-relatorio tfoot.print-layout-tfoot {
                display: table-footer-group !important;
              }
              #printable-relatorio table.print-layout-table > tfoot > tr > td.print-footer-space {
                height: 9mm !important;
              }
              #printable-relatorio .print-footer {
                position: fixed !important;
                bottom: 0 !important;
                left: 0 !important;
                right: 0 !important;
                height: 7mm !important;
                display: flex !important;
                align-items: flex-end !important;
                justify-content: space-between !important;
                margin: 0 !important;
                padding: 4px 0 0 !important;
                font-family: Arial, Helvetica, sans-serif !important;
                font-size: 7px !important;
                font-style: italic !important;
                color: #64748b !important;
                background: white !important;
                border-top: 0.5px solid #cbd5e1 !important;
                box-sizing: border-box !important;
              }
            }
            #printable-relatorio {
              font-family: Arial, Helvetica, sans-serif;
              color: #111;
              font-size: 10px;
            }
            #printable-relatorio table {
              width: 100%;
              border-collapse: collapse;
              table-layout: fixed;
            }
            #printable-relatorio .doc-header {
              border: 1px solid #111;
            }
            #printable-relatorio .doc-header td {
              border: 1px solid #111;
              vertical-align: middle;
            }
            #printable-relatorio .logo-cell,
            #printable-relatorio .school-logo-cell {
              width: 18%;
              text-align: center;
              padding: 8px 4px;
              vertical-align: middle;
            }
            #printable-relatorio .school-cell {
              width: 64%;
              padding: 6px 8px;
              text-align: left;
              vertical-align: top;
            }
            #printable-relatorio .field {
              margin-bottom: 5px;
            }
            #printable-relatorio .field:last-child {
              margin-bottom: 0;
            }
            #printable-relatorio .field-row {
              display: flex;
              justify-content: space-between;
              align-items: flex-start;
              gap: 12px;
              margin-bottom: 5px;
            }
            #printable-relatorio .field-row .field {
              margin-bottom: 0;
            }
            #printable-relatorio .field-row .field-inep {
              text-align: left;
            }
            #printable-relatorio .field-row .field-emissao {
              text-align: right;
              margin-left: auto;
            }
            #printable-relatorio .label {
              display: block;
              font-size: 7px;
              font-weight: 700;
              text-transform: uppercase;
              letter-spacing: 0.02em;
              color: #333;
              margin-bottom: 1px;
            }
            #printable-relatorio .value {
              display: block;
              font-size: 10px;
              font-weight: 700;
              text-transform: uppercase;
              line-height: 1.25;
              color: #111;
            }
            #printable-relatorio .title-bar {
              border: 1px solid #111;
              border-top: none;
              text-align: center;
              font-weight: 700;
              font-size: 14px;
              padding: 7px 4px;
              text-transform: uppercase;
              letter-spacing: 0.06em;
            }
            #printable-relatorio .filters-table td {
              border: 1px solid #111;
              border-top: none;
              padding: 4px 6px;
              vertical-align: top;
            }
            #printable-relatorio .content-table {
              margin-top: 0;
              border: 1px solid #111;
              border-top: none;
            }
            #printable-relatorio .content-table th,
            #printable-relatorio .content-table td {
              border: 1px solid #111;
              padding: 3px 5px;
              font-size: 9px;
              line-height: 1.25;
              vertical-align: middle;
            }
            #printable-relatorio .content-table th {
              background: #ececec;
              text-align: center;
              font-weight: 700;
              text-transform: uppercase;
              font-size: 8px;
            }
            #printable-relatorio .col-num { width: 6%; text-align: center; }
            #printable-relatorio .col-cod { width: 14%; text-align: center; word-break: break-all; }
            #printable-relatorio .col-nome { width: 48%; text-align: left; text-transform: uppercase; }
            #printable-relatorio .col-nasc { width: 16%; text-align: center; }
            #printable-relatorio .col-sit { width: 16%; text-align: center; text-transform: uppercase; }
            #printable-relatorio .empty-row td { height: 15px; }
            #printable-relatorio .print-note {
              margin-top: 6px;
              font-size: 7px;
              color: #555;
              text-align: right;
            }
          `}} />

          <table className="print-layout-table">
            <tbody>
              <tr>
                <td className="print-layout-cell">
                  <div className="sheet">
            <table className="doc-header">
              <tbody>
                <tr>
                  <td className="logo-cell">
                    <img src="/semed.png" alt="Logo SEMED" style={{ width: 78, height: 78, objectFit: 'contain', margin: '0 auto' }} />
                  </td>
                  <td className="school-cell">
                    <div className="field-row">
                      {inepEscola ? (
                        <div className="field field-inep">
                          <span className="label">INEP</span>
                          <span className="value">{inepEscola}</span>
                        </div>
                      ) : null}
                      <div className="field field-emissao">
                        <span className="label">Data emissão</span>
                        <span className="value">{dataEmissao}</span>
                      </div>
                    </div>
                    <div className="field">
                      <span className="label">Escola</span>
                      <span className="value">{escolaNome}</span>
                    </div>
                    {enderecoEscola ? (
                      <div className="field">
                        <span className="label">Endereço</span>
                        <span className="value">{enderecoEscola}</span>
                      </div>
                    ) : null}
                  </td>
                  <td className="school-logo-cell">
                    <img
                      src={logoEscola}
                      alt={`Logo ${escolaNome}`}
                      style={{ width: 78, height: 78, objectFit: 'contain', margin: '0 auto' }}
                    />
                  </td>
                </tr>
              </tbody>
            </table>

            <div className="title-bar">Relação de alunos</div>

            <table className="filters-table">
              <tbody>
                <tr>
                  <td style={{ width: '12%' }}>
                    <span className="label">Ano</span>
                    <span className="value">{APP_CONFIG.YEAR}</span>
                  </td>
                  <td style={{ width: '34%' }}>
                    <span className="label">Ensino / Projeto</span>
                    <span className="value">{turmaSelecionada.ensino || '—'}</span>
                  </td>
                  <td style={{ width: '20%' }}>
                    <span className="label">Fase</span>
                    <span className="value">{turmaSelecionada.fase || '—'}</span>
                  </td>
                  <td style={{ width: '16%' }}>
                    <span className="label">Turma</span>
                    <span className="value">{codigoTurma}</span>
                  </td>
                  <td style={{ width: '18%' }}>
                    <span className="label">Turno</span>
                    <span className="value">{turmaSelecionada.turno || '—'}</span>
                  </td>
                </tr>
              </tbody>
            </table>

            <table className="content-table">
              <thead>
                <tr>
                  <th className="col-num">Nº</th>
                  <th className="col-cod">Código aluno</th>
                  <th className="col-nome">Nome aluno</th>
                  <th className="col-nasc">Data nascimento</th>
                  <th className="col-sit">Situação</th>
                </tr>
              </thead>
              <tbody>
                {alunos.map((aluno, index) => (
                  <tr key={aluno.id}>
                    <td className="col-num">{formatarNumeroLista(index + 1)}</td>
                    <td className="col-cod">{formatarCodigoAluno(aluno.matricula)}</td>
                    <td className="col-nome">{aluno.nome}</td>
                    <td className="col-nasc">{formatarDataNascimentoLista(aluno.data_nascimento)}</td>
                    <td className="col-sit">{mapearSituacaoAluno(aluno.status)}</td>
                  </tr>
                ))}
                {Array.from({ length: linhasVazias }).map((_, index) => (
                  <tr key={`empty-${index}`} className="empty-row">
                    <td className="col-num">&nbsp;</td>
                    <td className="col-cod">&nbsp;</td>
                    <td className="col-nome">&nbsp;</td>
                    <td className="col-nasc">&nbsp;</td>
                    <td className="col-sit">&nbsp;</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="print-note">
              Total: {alunos.length} {alunos.length === 1 ? 'aluno' : 'alunos'}
            </div>
                  </div>
                </td>
              </tr>
            </tbody>
            <tfoot className="print-layout-tfoot">
              <tr>
                <td className="print-footer-space">&nbsp;</td>
              </tr>
            </tfoot>
          </table>

          <div className="print-footer">
            <div>Gerado pelo Sistema DDigital em {new Date().toLocaleString('pt-BR')}</div>
            <div>Relação de Alunos - SEMED - Lábrea/AM</div>
          </div>
        </div>
      )}
    </div>
  );
}
