import React, { useState, useEffect } from 'react';
import { ChevronDown, Printer, Search, Users } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { APP_CONFIG } from '../config/appConfig';
import type { NotaRecord, TurmaRelatorioInfo } from '../services/turmaService';
import * as OfflineTurmaService from '../services/turmaServiceOffline';
import { obterHistoricoConsolidadoTurma } from '../services/transferenciasService';
import {
  calcularRecuperacaoFinalTransferida,
  calcularSomaBimestreTransferido,
  type NotaConsolidadaItem,
} from '../utils/consolidacaoTransferencia';
import { Aluno, Avaliacao, useTurma } from '../contexts/TurmaContext';
import {
  chaveTurmaRelatorio,
  escolherTurmaRelatorio,
  escolaTrabalhoRelatorio,
  extrairEscolasRelatorio,
  filtrarTurmasRelatorioEscolaAtiva,
  filtrarTurmasRelatorioPorEscola,
  nomeProfessorRelatorio,
  nomeSecretarioRelatorio,
  nomeDiretorRelatorio,
} from '../utils/relatorioFiltro';
import FiltroEscolaRelatorio from '../components/common/FiltroEscolaRelatorio';
import { useToast } from '../components/common/Toast';
import { classeElipseNota, corNota, limitePontosBimestre } from '../utils/corNota';
import { getEscolaLogo, LOGO_PADRAO_SEMED } from '../utils/escolaUtils';
import { imprimirRelatorio, PRINT_RELATORIO_MEDIA_CSS } from '../utils/printRelatorio';
import { calcularNotaRecuperacaoFinal } from '../utils/recuperacaoPeriodo';
import { StatusBadge, TableSkeleton } from '../components/ui/UIPrimitives';

export default function RelatorioMedias() {
  const { user } = useAuth();
  const { turmaAtiva } = useTurma();
  const { showError } = useToast();
  const [turmas, setTurmas] = useState<TurmaRelatorioInfo[]>([]);
  const [escolaFiltro, setEscolaFiltro] = useState('');
  const [selectedTurma, setSelectedTurma] = useState('');
  const [loading, setLoading] = useState(true);
  
  const [dataLoading, setDataLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [alunos, setAlunos] = useState<Aluno[]>([]);
  const [avaliacoes, setAvaliacoes] = useState<Avaliacao[]>([]);
  const [notas, setNotas] = useState<NotaRecord[]>([]);
  const [notasConsolidadas, setNotasConsolidadas] = useState<NotaConsolidadaItem[]>([]);
  const [componenteAtivo, setComponenteAtivo] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  const fetchTurmasProfessor = React.useCallback(async () => {
    setLoading(true);
    try {
      if (!user) return;
      const escolaId = escolaTrabalhoRelatorio(user, turmaAtiva);
      const aplicarTurmas = (lista: TurmaRelatorioInfo[]) => {
        const turmasVisiveis = filtrarTurmasRelatorioEscolaAtiva(
          lista,
          escolaId,
          user.escolaAtivaTurno,
        );
        setTurmas(turmasVisiveis);
        setSelectedTurma((prev) =>
          prev && turmasVisiveis.some((t) => chaveTurmaRelatorio(t.id, t.componente) === prev)
            ? prev
            : turmasVisiveis.length > 0
            ? escolherTurmaRelatorio(turmasVisiveis, turmaAtiva, escolaId)
            : ''
        );
      };

      const cachedLocal = await OfflineTurmaService.getCachedTurmasRelatorio(user);
      if (cachedLocal.length > 0) {
        aplicarTurmas(cachedLocal);
        setLoading(false);
      }

      const finalTurmas = await OfflineTurmaService.fetchTurmasRelatorio(user);
      aplicarTurmas(finalTurmas);
    } catch (err) {
      console.error('Erro ao buscar turmas:', err);
      showError('Não foi possível carregar as turmas.');
    } finally {
      setLoading(false);
    }
  }, [user, showError, turmaAtiva]);

  const escolasDisponiveis = React.useMemo(() => extrairEscolasRelatorio(turmas), [turmas]);
  const mostrarFiltroEscola = user?.role === 'ADMIN' || escolasDisponiveis.length > 1;
  const turmasVisiveis = React.useMemo(
    () => filtrarTurmasRelatorioPorEscola(turmas, escolaFiltro),
    [turmas, escolaFiltro],
  );

  const handleMudarEscola = (novaEscolaId: string) => {
    setEscolaFiltro(novaEscolaId);
    setHasSearched(false);
    setAlunos([]);
    setAvaliacoes([]);
    setNotas([]);
    const candidatas = filtrarTurmasRelatorioPorEscola(turmas, novaEscolaId);
    setSelectedTurma(candidatas[0] ? chaveTurmaRelatorio(candidatas[0].id, candidatas[0].componente) : '');
  };

  useEffect(() => {
    if (user?.email) {
      fetchTurmasProfessor();
    }
  }, [user, user?.escolaAtivaId, user?.escolaAtivaTurno, fetchTurmasProfessor]);


  const handleExibir = async () => {
    if (!selectedTurma) return;
    setDataLoading(true);
    setHasSearched(true);
    try {
      const [turmaId, rawComp] = selectedTurma.split('|');
      const turmaObj = turmas.find(t => `${t.id}|${t.componente}` === selectedTurma) || turmas.find(t => t.id === turmaId);
      const componente = (rawComp || turmaObj?.componente || '').trim();
      const tid = turmaId.split('||')[0];
      
      setComponenteAtivo(componente);

      const alunosPromise = OfflineTurmaService.fetchAlunos(tid).then(async (alunosData) => {
        setAlunos(alunosData);
        const consolidado = await obterHistoricoConsolidadoTurma(tid, alunosData.map(a => a.id)).catch(() => null);
        return consolidado;
      });
      const avPromise = OfflineTurmaService.fetchAvaliacoes(tid, componente);

      const [consolidado, avRes] = await Promise.all([alunosPromise, avPromise]);
      setAvaliacoes(avRes.avaliacoes);
      setNotas(avRes.notasData);
      setNotasConsolidadas((consolidado?.notas || []) as NotaConsolidadaItem[]);
    } catch (err) {
      console.error(err);
      showError('Erro ao buscar dados do relatório.');
    } finally {
      setDataLoading(false);
    }
  };

  const getNota = (alunoId: string, avaliacaoId: string) => {
    const notaRow = notas.find(n => n.aluno_id?.toString() === alunoId?.toString() && n.avaliacao_id?.toString() === avaliacaoId?.toString());
    return notaRow ? notaRow.valor : null;
  };

  const isSecondCall = (tipo?: string) => {
    if (!tipo) return false;
    return (tipo.includes('2CH') || tipo.includes('CH') || tipo.toLowerCase().includes('chamada')) && !tipo.includes('RP') && !tipo.toLowerCase().includes('recupera');
  };

  const isRecuperacao = (tipo?: string) => {
    if (!tipo) return false;
    return tipo.includes('RP') || tipo.toLowerCase().includes('recupera');
  };

  const calcularSomaBimestre = (alunoId: string, bimestre: string) => {
    const prefix = bimestre[0];
    const avsBimestre = avaliacoes.filter(a => a.bimestre && a.bimestre[0] === prefix);
    const principalAvs = avsBimestre.filter(a => !a.parent_id && a.tipo.startsWith('AV') && !isRecuperacao(a.tipo) && !isSecondCall(a.tipo));

    let temNotaLocal = false;
    let soma = 0;
    principalAvs.forEach(av => {
      const rp = avsBimestre.find(a => String(a.parent_id) === String(av.id) && isRecuperacao(a.tipo));
      const ch = avsBimestre.find(a => String(a.parent_id) === String(av.id) && isSecondCall(a.tipo));
      const rawAv = getNota(alunoId, av.id);
      const rawCh = ch ? getNota(alunoId, ch.id) : null;
      const rawRp = rp ? getNota(alunoId, rp.id) : null;
      if (rawAv !== null || rawCh !== null || rawRp !== null) {
        temNotaLocal = true;
      }
      soma += Math.max(Number(rawAv ?? 0), Number(rawCh ?? 0), Number(rawRp ?? 0));
    });

    if (!temNotaLocal && notasConsolidadas.length > 0) {
      const transferido = calcularSomaBimestreTransferido(alunoId, bimestre, componenteAtivo, notasConsolidadas);
      if (transferido !== null) return transferido.soma;
    }

    if (principalAvs.length === 0) return null;

    const bimNumber = parseInt(bimestre[0]);
    const maxLimit = (bimNumber === 1 || bimNumber === 2) ? 20 : 30;

    return Math.min(soma, maxLimit);
  };

  const obterRecupFinal = (alunoId: string) => {
    const recupLocal = calcularNotaRecuperacaoFinal(alunoId, avaliacoes, getNota);
    if (recupLocal.nota !== null) return recupLocal;
    if (notasConsolidadas.length > 0) {
      const recupTransferida = calcularRecuperacaoFinalTransferida(alunoId, componenteAtivo, notasConsolidadas);
      if (recupTransferida.nota !== null) return recupTransferida;
    }
    return recupLocal;
  };

  const selectedTurmaObj = turmas.find(t => `${t.id}|${t.componente}` === selectedTurma) || turmas.find(t => t.id === selectedTurma);
  const logoEscola = getEscolaLogo({
    nome: selectedTurmaObj?.escolaNome,
    logo_url: selectedTurmaObj?.escolaLogoUrl,
  });

  return (
    <div className="space-y-6 pb-10">
      <div className="no-print mx-auto max-w-[1400px] space-y-6 px-4 pt-4 sm:px-6">
        <div className="dd-card p-5 sm:p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--dd-border)] pb-4">
            <div className="flex items-center gap-3">
              <h2 className="text-base font-semibold text-[var(--dd-ink)]">Pesquisa de médias</h2>
              <StatusBadge tone="success">Ano: {APP_CONFIG.YEAR}</StatusBadge>
            </div>
            <button
              type="button"
              onClick={() => imprimirRelatorio()}
              disabled={!hasSearched || alunos.length === 0 || dataLoading}
              className="dd-btn-secondary h-9 gap-2 px-4 text-xs"
            >
              <Printer className="h-4 w-4 text-[var(--dd-primary)]" />
              Imprimir
            </button>
          </div>

          <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-12">
            {mostrarFiltroEscola && (
              <FiltroEscolaRelatorio
                escolas={escolasDisponiveis}
                value={escolaFiltro}
                onChange={handleMudarEscola}
                incluirTodasAtivas={user?.role === 'ADMIN'}
                disabled={loading}
                className="md:col-span-4"
                id="filtro-escola-medias"
              />
            )}

            <div className={mostrarFiltroEscola ? 'md:col-span-5' : 'md:col-span-8'}>
              <label className="mb-1.5 block text-xs font-medium text-[var(--dd-ink-muted)]">Turma</label>
              <div className="relative">
                <Users className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
                <select
                  value={selectedTurma}
                  onChange={(e) => setSelectedTurma(e.target.value)}
                  className="dd-select appearance-none h-10 pl-9 pr-10 text-sm font-medium"
                >
                  {loading ? (
                    <option>Carregando turmas...</option>
                  ) : turmasVisiveis.length > 0 ? (
                    turmasVisiveis.map(t => (
                      <option key={`${t.id}|${t.componente}`} value={`${t.id}|${t.componente}`}>
                        {t.ensino} - {t.fase} {t.numero} - {t.componente}
                        {!escolaFiltro && mostrarFiltroEscola && t.escolaNome ? ` (${t.escolaNome})` : ''}
                      </option>
                    ))
                  ) : (
                    <option>Nenhuma turma encontrada</option>
                  )}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" aria-hidden="true" />
              </div>
            </div>
            <div className={mostrarFiltroEscola ? 'md:col-span-3' : 'md:col-span-4'}>
              <button
                type="button"
                onClick={handleExibir}
                disabled={dataLoading}
                className="dd-btn-primary h-10 w-full gap-2 px-5 text-sm"
              >
                <Search className="h-4 w-4" />
                <span>{dataLoading ? 'Buscando...' : 'Exibir'}</span>
              </button>
            </div>
          </div>
        </div>

        {hasSearched && (
          <div className="dd-card overflow-hidden">
            <div className="space-y-4 border-b border-[var(--dd-border)] p-5">
              <h3 className="text-base font-semibold text-[var(--dd-ink)]">Alunos</h3>
              <div className="relative w-full">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
                <input
                  type="text"
                  placeholder="Pesquisar por nome do aluno..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="dd-input h-10 pl-9 text-sm"
                />
              </div>
            </div>

            {dataLoading ? (
              <div className="p-5">
                <TableSkeleton rows={6} cols={8} />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="dd-table w-full text-left text-sm">
                  <thead>
                    <tr>
                      <th className="w-14 text-center">Nº</th>
                      <th className="min-w-[260px]">Nome do aluno</th>
                      <th className="text-center">Motivo saída</th>
                      <th className="text-center">Data saída</th>
                      {['1º BIM', '2º BIM', '3º BIM', '4º BIM', 'RECUP'].map(label => (
                        <th key={label} className="min-w-[88px] text-center">{label}</th>
                      ))}
                      <th className="min-w-[116px] bg-[var(--dd-primary-soft)] text-center">Nota final</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const turmaObj = turmas.find(t => `${t.id}|${t.componente}` === selectedTurma);
                      const turmaNomeRaw = turmaObj?.nome || 'N/D';
                      const partesTurma = turmaNomeRaw.split(' ');
                      const _turmaPart = partesTurma.length > 1 ? partesTurma.pop() : '';
                      const _fasePart = partesTurma.join(' ') || turmaNomeRaw;

                      return alunos.filter(a => a.nome.toLowerCase().includes(searchTerm.toLowerCase())).map((aluno, index) => {
                        const m1 = calcularSomaBimestre(aluno.id, '1. BIMESTRE');
                        const m2 = calcularSomaBimestre(aluno.id, '2. BIMESTRE');
                        const m3 = calcularSomaBimestre(aluno.id, '3. BIMESTRE');
                        const m4 = calcularSomaBimestre(aluno.id, '4. BIMESTRE');
                        const recup = obterRecupFinal(aluno.id);

                        const validMedias = [m1, m2, m3, m4, recup.nota].filter(m => m !== null) as number[];
                        const somaFinal = validMedias.length > 0 ? validMedias.reduce((a, b) => a + b, 0) : null;

                        const renderMediaPill = (val: number | null, maximo: number) => {
                          if (val === null) return <span className="inline-flex min-w-[48px] justify-center px-2 py-1 text-xs font-medium text-[var(--dd-ink-subtle)]">—</span>;
                          return (
                            <span className={`inline-flex min-w-[52px] justify-center rounded-full px-2.5 py-1 text-xs font-bold text-white dd-tabular ${classeElipseNota(val, maximo)}`}>
                              {val.toFixed(1).replace('.', ',')}
                            </span>
                          );
                        };

                        return (
                          <tr key={aluno.id}>
                            <td className="text-center text-xs font-semibold dd-tabular text-[var(--dd-ink-subtle)]">
                              {(index + 1).toString().padStart(2, '0')}
                            </td>
                            <td>
                              <span className="text-sm font-semibold uppercase text-[var(--dd-primary)]">
                                {aluno.nome}
                              </span>
                            </td>
                            <td className="text-center text-xs text-[var(--dd-ink-subtle)]">—</td>
                            <td className="text-center text-xs text-[var(--dd-ink-subtle)]">—</td>
                            <td className="text-center">{renderMediaPill(m1, limitePontosBimestre(1))}</td>
                            <td className="text-center">{renderMediaPill(m2, limitePontosBimestre(2))}</td>
                            <td className="text-center">{renderMediaPill(m3, limitePontosBimestre(3))}</td>
                            <td className="text-center">{renderMediaPill(m4, limitePontosBimestre(4))}</td>
                            <td className="text-center">{renderMediaPill(recup.nota, recup.maximo)}</td>
                            <td className="bg-[var(--dd-primary-soft)]/50 text-center font-bold">
                              {renderMediaPill(somaFinal, 100)}
                            </td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Área de Impressão (invisível na tela, visível apenas na impressão) */}
      {selectedTurmaObj && (
        <div id="printable-relatorio" aria-hidden="true" style={{ display: 'none' }}>
          <style dangerouslySetInnerHTML={{ __html: `
            ${PRINT_RELATORIO_MEDIA_CSS}
            #printable-relatorio table { width: 100%; border-collapse: collapse; table-layout: fixed; }
            #printable-relatorio th, #printable-relatorio td { border: 1px solid black; padding: 4px; text-align: left; font-size: 8px; font-family: Arial, sans-serif; }
            #printable-relatorio .header-grid { width: 100%; border: 1px solid black; border-collapse: collapse; }
            #printable-relatorio .header-grid td { border: 1px solid black; padding: 2px 6px; }
            #printable-relatorio .label { font-size: 6px; text-transform: uppercase; font-weight: normal; margin-bottom: 1px; color: #333; }
            #printable-relatorio .value { font-size: 9px; font-weight: bold; text-transform: uppercase; }
            #printable-relatorio .title-bar { border: 1px solid black; border-top: none; padding: 6px; text-align: center; font-weight: bold; font-size: 14px; text-transform: uppercase; }
            #printable-relatorio .content-table { margin-top: 15px; border: 1px solid black; width: 100%; border-collapse: collapse; }
            #printable-relatorio .content-table th { background: #eee; text-align: center; font-weight: bold; padding: 6px; border: 1px solid black; font-size: 8px; }
            #printable-relatorio .content-table td { border: 1px solid black; padding: 4px; font-size: 8px; }
            #printable-relatorio .signatures { margin-top: 0; padding-top: 16px; padding-bottom: 6px; display: flex; justify-content: space-around; break-inside: avoid; page-break-inside: avoid; }
            #printable-relatorio .sig-line { border-top: 1px solid black; width: 250px; text-align: center; padding-top: 4px; font-size: 8px; font-weight: bold; margin-top: 25px; }
          `}} />

          <table className="print-layout-table">
            <tbody>
              <tr>
                <td className="print-layout-cell">
                  <div className="bg-white text-black">
            {/* Cabeçalho Oficial */}
            <div className="doc-header flex border border-black overflow-hidden">
              {/* Lado Esquerdo: SEMED */}
              <div className="w-[20%] border-r border-black p-4 flex flex-col items-center justify-center text-center">
                <img src="/semed.png" alt="Logo SEMED" className="w-16 h-16 mb-1 object-contain" />
                <div className="font-bold text-[8px] leading-tight uppercase">
                  Secretaria Municipal de Educação<br />
                  Lábrea - AM
                </div>
              </div>

              {/* Centro: Tabela de Metadados */}
              <table className="flex-1 header-grid border-none">
                <tbody>
                  <tr className="h-8">
                    <td colSpan={3} className="border-t-0 border-r-0">
                      <div className="label">Escola:</div>
                      <div className="value shadow-none">{selectedTurmaObj.escolaNome}</div>
                    </td>
                  </tr>
                  <tr className="h-8">
                    <td width="55%" className="border-r border-black">
                      <div className="label">Ensino:</div>
                      <div className="value">{selectedTurmaObj.ensino}</div>
                    </td>
                    <td width="25%" className="border-r border-black">
                      <div className="label">Turno:</div>
                      <div className="value">{selectedTurmaObj.turno}</div>
                    </td>
                    <td width="20%" className="border-r-0">
                      <div className="label">Turma:</div>
                      <div className="value">{selectedTurmaObj.numero}</div>
                    </td>
                  </tr>
                  <tr className="h-8">
                    <td className="border-r border-black">
                      <div className="label">Fase:</div>
                      <div className="value">{selectedTurmaObj.fase}</div>
                    </td>
                    <td className="border-r border-black">
                      <div className="label">Componente:</div>
                      <div className="value">{selectedTurmaObj.componente?.toUpperCase()}</div>
                    </td>
                    <td className="border-r-0">
                      <div className="label">Período Letivo:</div>
                      <div className="value">ANUAL</div>
                    </td>
                  </tr>
                  <tr className="h-8">
                    <td colSpan={3} className="border-b-0 border-r-0">
                      <div className="label">Professor:</div>
                      <div className="value">{nomeProfessorRelatorio(selectedTurmaObj, user)}</div>
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* Lado Direito: Escola */}
              <div className="w-[20%] border-l border-black p-4 flex flex-col items-center justify-center text-center">
                <img
                  src={logoEscola}
                  alt={`Logo da ${selectedTurmaObj.escolaNome}`}
                  className="w-16 h-16 mb-1 object-contain"
                  onError={(e) => {
                    if (e.currentTarget.src.endsWith(LOGO_PADRAO_SEMED)) return;
                    e.currentTarget.src = LOGO_PADRAO_SEMED;
                  }}
                />
                <div className="font-bold text-[8px] leading-tight uppercase">
                  {selectedTurmaObj.escolaNome}
                </div>
              </div>
            </div>

            {/* Title Bar */}
            <div className="title-bar">
              RELATÓRIO DE MÉDIAS DO COMPONENTE
            </div>

            {/* Tabela de Dados */}
            <table className="content-table">
              <thead>
                <tr>
                  <th style={{ width: '4%', textAlign: 'center' }}>Nº</th>
                  <th style={{ width: '38%' }}>NOME DO ALUNO</th>
                  <th style={{ width: '14%', textAlign: 'center' }}>MOTIVO SAÍDA</th>
                  <th style={{ width: '14%', textAlign: 'center' }}>DATA SAÍDA</th>
                  <th style={{ width: '6%', textAlign: 'center' }}>1º BIM</th>
                  <th style={{ width: '6%', textAlign: 'center' }}>2º BIM</th>
                  <th style={{ width: '6%', textAlign: 'center' }}>3º BIM</th>
                  <th style={{ width: '6%', textAlign: 'center' }}>4º BIM</th>
                  <th style={{ width: '6%', textAlign: 'center' }}>RECUP</th>
                  <th style={{ width: '6%', textAlign: 'center' }}>NOTA FINAL</th>
                </tr>
              </thead>
              <tbody>
                {alunos.filter(a => a.nome.toLowerCase().includes(searchTerm.toLowerCase())).map((aluno, index) => {
                  const m1 = calcularSomaBimestre(aluno.id, '1. BIMESTRE');
                  const m2 = calcularSomaBimestre(aluno.id, '2. BIMESTRE');
                  const m3 = calcularSomaBimestre(aluno.id, '3. BIMESTRE');
                  const m4 = calcularSomaBimestre(aluno.id, '4. BIMESTRE');
                  const recup = obterRecupFinal(aluno.id);
                  
                  const validMedias = [m1, m2, m3, m4, recup.nota].filter(m => m !== null) as number[];
                  const somaFinal = validMedias.length > 0 ? validMedias.reduce((a, b) => a + b, 0) : null;
                  
                  return (
                    <tr key={aluno.id}>
                      <td style={{ textAlign: 'center' }}>{(index + 1).toString().padStart(2, '0')}</td>
                      <td style={{ textTransform: 'uppercase', fontWeight: 'bold' }}>{aluno.nome}</td>
                      <td style={{ textAlign: 'center' }}>-</td>
                      <td style={{ textAlign: 'center' }}>-</td>
                      <td style={{ textAlign: 'center', color: m1 !== null ? corNota(m1, limitePontosBimestre(1)) : undefined }}>{m1 !== null ? m1.toFixed(1).replace('.', ',') : '-'}</td>
                      <td style={{ textAlign: 'center', color: m2 !== null ? corNota(m2, limitePontosBimestre(2)) : undefined }}>{m2 !== null ? m2.toFixed(1).replace('.', ',') : '-'}</td>
                      <td style={{ textAlign: 'center', color: m3 !== null ? corNota(m3, limitePontosBimestre(3)) : undefined }}>{m3 !== null ? m3.toFixed(1).replace('.', ',') : '-'}</td>
                      <td style={{ textAlign: 'center', color: m4 !== null ? corNota(m4, limitePontosBimestre(4)) : undefined }}>{m4 !== null ? m4.toFixed(1).replace('.', ',') : '-'}</td>
                      <td style={{ textAlign: 'center', color: recup.nota !== null ? corNota(recup.nota, recup.maximo) : undefined }}>
                        {recup.nota !== null ? recup.nota.toFixed(1).replace('.', ',') : '-'}
                      </td>
                      <td style={{ textAlign: 'center', fontWeight: 'bold', color: somaFinal !== null ? corNota(somaFinal, 100) : undefined }}>
                        {somaFinal !== null ? somaFinal.toFixed(1).replace('.', ',') : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
                  </div>
                </td>
              </tr>
              <tr>
                <td className="print-signatures-cell">
                  <div className="signatures">
                    <div className="sig-line">
                      {nomeSecretarioRelatorio(selectedTurmaObj, user) || 'SECRETÁRIO(A)'}<br />
                      <span className="text-[7px] text-gray-500 font-normal uppercase">
                        {nomeSecretarioRelatorio(selectedTurmaObj, user) ? 'Secretário(a)' : 'Assinatura'}
                      </span>
                    </div>
                    <div className="sig-line">
                      {nomeDiretorRelatorio(selectedTurmaObj, user) || 'DIRETOR(A)'}<br />
                      <span className="text-[7px] text-gray-500 font-normal uppercase">
                        {nomeDiretorRelatorio(selectedTurmaObj, user) ? 'Diretor(a)' : 'Assinatura'}
                      </span>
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
            <div>Relatório de Médias do Componente - SEMED - Lábrea/AM</div>
          </div>
        </div>
      )}
    </div>
  );
}
