import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, Download, Loader2, Search } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import {
  listarTransferenciasAluno,
  type StatusTransferencia,
  type TransferenciaResumo,
} from '../services/transferenciasService';
import { getEscolaLogo, isNomeValido, LOGO_PADRAO_SEMED, obterEquipeEscolar } from '../utils/escolaUtils';
import { nomeArquivoRelatorioAluno, salvarElementoComoPdf } from '../utils/printRelatorio';
import { translateSupabaseError } from '../utils/supabaseErrors';
import { useToast } from '../components/common/Toast';
import { EmptyPanel, Skeleton, StatusBadge } from '../components/ui/UIPrimitives';

interface EscolaInfo {
  id: string;
  nome: string;
  inep?: string | null;
  distrito?: string | null;
  logo_url?: string | null;
  diretor?: string | null;
  secretario?: string | null;
}

function formatDataBr(iso?: string | null): string {
  if (!iso) return '—';
  const partes = iso.slice(0, 10).split('-');
  if (partes.length === 3) return `${partes[2]}/${partes[1]}/${partes[0]}`;
  return iso;
}

function labelStatus(status: StatusTransferencia): string {
  if (status === 'AGUARDANDO_RECEBIMENTO') return 'Aguardando recebimento';
  if (status === 'RECEBIDA') return 'Recebida';
  return 'Cancelada';
}

export default function RelatorioTransferencias() {
  const { user } = useAuth();
  const { showError, showSuccess } = useToast();

  const [transferencias, setTransferencias] = useState<TransferenciaResumo[]>([]);
  const [escolasMap, setEscolasMap] = useState<Map<string, EscolaInfo>>(new Map());
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = useState('');
  const [filtroStatus, setFiltroStatus] = useState<'TODAS' | StatusTransferencia>('TODAS');
  const [docAtivo, setDocAtivo] = useState<TransferenciaResumo | null>(null);
  const [gerandoId, setGerandoId] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const escolaFiltro =
        user?.role === 'SECRETARIO' || user?.role === 'GESTOR' ? user.escola_id || null : null;

      const dados = await listarTransferenciasAluno({ escolaId: escolaFiltro });
      setTransferencias(dados);

      const escolaIds = Array.from(
        new Set(
          dados
            .flatMap((t) => [t.escola_origem_id, t.escola_destino_id])
            .filter((id): id is string => Boolean(id))
        )
      );

      if (escolaIds.length > 0) {
        const { data: escolasData } = await supabase
          .from('escolas')
          .select('id, nome, inep, distrito, logo_url, diretor, secretario')
          .in('id', escolaIds);

        const mapa = new Map<string, EscolaInfo>();
        const escolasList = (escolasData || []) as EscolaInfo[];
        await Promise.all(
          escolasList.map(async (e) => {
            const { diretorNome, secretarioNome } = await obterEquipeEscolar(
              supabase,
              e.id,
              e.diretor,
              e.secretario
            );
            mapa.set(e.id, {
              ...e,
              diretor: diretorNome || e.diretor || '',
              secretario: secretarioNome || e.secretario || '',
            });
          })
        );
        setEscolasMap(mapa);
      } else {
        setEscolasMap(new Map());
      }
    } catch (err) {
      showError(translateSupabaseError(err));
    } finally {
      setLoading(false);
    }
  }, [user, showError]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return transferencias.filter((t) => {
      if (filtroStatus !== 'TODAS' && t.status !== filtroStatus) return false;
      if (!q) return true;
      return (
        t.aluno_nome.toLowerCase().includes(q) ||
        t.protocolo.toLowerCase().includes(q) ||
        (t.aluno_matricula || '').toLowerCase().includes(q) ||
        t.escola_origem_nome.toLowerCase().includes(q) ||
        (t.escola_destino_nome || '').toLowerCase().includes(q)
      );
    });
  }, [transferencias, busca, filtroStatus]);

  const gerarGuiaPdf = async (item: TransferenciaResumo) => {
    if (gerandoId) return;
    setGerandoId(item.id);
    setDocAtivo(item);
    try {
      await new Promise((resolve) => window.setTimeout(resolve, 220));
      await salvarElementoComoPdf(
        'relatorio-transferencia-print',
        nomeArquivoRelatorioAluno('Guia de Transferência', item.aluno_nome)
      );
      showSuccess('Guia de Transferência gerada em PDF.');
    } catch {
      showError('Não foi possível gerar o PDF da Guia de Transferência.');
    } finally {
      setGerandoId(null);
    }
  };

  const escolaOrigem = docAtivo ? escolasMap.get(docAtivo.escola_origem_id) : undefined;
  const diretorExibicao = isNomeValido(escolaOrigem?.diretor || '') ? (escolaOrigem?.diretor || '').trim() : '';
  const secretarioExibicao = isNomeValido(escolaOrigem?.secretario || '') ? (escolaOrigem?.secretario || '').trim() : '';
  const logoEscola = getEscolaLogo({
    logo_url: escolaOrigem?.logo_url,
    nome: escolaOrigem?.nome || docAtivo?.escola_origem_nome,
  });
  const emitidoEm = new Date();
  const dataEmissao = emitidoEm.toLocaleDateString('pt-BR');
  const horaEmissao = emitidoEm.toLocaleTimeString('pt-BR');

  return (
    <div className="portal-page space-y-6">
      <header className="portal-page-heading">
        <div>
          <h1>Relatório de Transferências</h1>
          <p>
            Emita a Guia de Transferência em PDF com protocolo, matrícula, data de nascimento e orientações para efetivar a matrícula na escola de destino.
          </p>
        </div>
      </header>

      <div className="dd-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
            <input
              type="text"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar por aluno, protocolo, matrícula ou escola..."
              className="dd-input h-10 pl-9 text-sm"
            />
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="filtro-status-transferencia" className="text-xs font-medium text-[var(--dd-ink-muted)] whitespace-nowrap">
              Situação:
            </label>
            <select
              id="filtro-status-transferencia"
              value={filtroStatus}
              onChange={(e) => setFiltroStatus(e.target.value as 'TODAS' | StatusTransferencia)}
              className="dd-select h-10 min-w-[190px] text-sm"
            >
              <option value="TODAS">Todas</option>
              <option value="AGUARDANDO_RECEBIMENTO">Aguardando recebimento</option>
              <option value="RECEBIDA">Recebida</option>
              <option value="CANCELADA">Cancelada</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="space-y-3 py-4">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : filtradas.length === 0 ? (
          <EmptyPanel
            icon={<ArrowRightLeft className="h-5 w-5" />}
            title="Nenhuma transferência encontrada"
            description="Quando uma transferência for liberada em Administração → Alunos, ela aparecerá aqui pronta para emissão da Guia de Transferência."
          />
        ) : (
          <div className="dd-table-wrap">
            <div className="overflow-x-auto">
              <table className="dd-table w-full text-left">
                <thead>
                  <tr>
                    <th>Estudante</th>
                    <th>Protocolo</th>
                    <th>Matrícula</th>
                    <th>Nascimento</th>
                    <th>Origem</th>
                    <th>Destino</th>
                    <th className="text-center">Situação</th>
                    <th className="text-right">Documento</th>
                  </tr>
                </thead>
                <tbody>
                  {filtradas.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <span className="font-semibold text-[var(--dd-ink)]">{t.aluno_nome}</span>
                      </td>
                      <td>
                        <span className="font-mono text-xs dd-tabular text-[var(--dd-ink-secondary)]">
                          {t.protocolo}
                        </span>
                      </td>
                      <td className="text-xs dd-tabular text-[var(--dd-ink-secondary)]">
                        {t.aluno_matricula || '—'}
                      </td>
                      <td className="text-xs dd-tabular text-[var(--dd-ink-secondary)]">
                        {formatDataBr(t.aluno_data_nascimento)}
                      </td>
                      <td className="text-xs text-[var(--dd-ink-secondary)]">
                        <span className="block font-medium text-[var(--dd-ink)]">{t.escola_origem_nome}</span>
                        <span className="text-[var(--dd-ink-muted)]">{t.turma_origem_nome || '—'}</span>
                      </td>
                      <td className="text-xs text-[var(--dd-ink-secondary)]">
                        {t.escola_destino_nome ? (
                          <>
                            <span className="block font-medium text-[var(--dd-ink)]">{t.escola_destino_nome}</span>
                            <span className="text-[var(--dd-ink-muted)]">{t.turma_destino_nome || '—'}</span>
                          </>
                        ) : (
                          <span className="text-[var(--dd-ink-muted)]">—</span>
                        )}
                      </td>
                      <td className="text-center">
                        <StatusBadge
                          tone={
                            t.status === 'RECEBIDA'
                              ? 'success'
                              : t.status === 'AGUARDANDO_RECEBIMENTO'
                              ? 'warning'
                              : 'neutral'
                          }
                        >
                          {labelStatus(t.status)}
                        </StatusBadge>
                      </td>
                      <td className="text-right">
                        <button
                          type="button"
                          disabled={gerandoId !== null}
                          onClick={() => void gerarGuiaPdf(t)}
                          className="dd-btn-primary h-8 gap-1.5 px-3 text-xs"
                        >
                          {gerandoId === t.id ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Gerando…
                            </>
                          ) : (
                            <>
                              <Download className="h-3.5 w-3.5" />
                              Gerar Guia
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Documento oculto reutilizando o mesmo modelo A4 da Guia de Transferência do Portal do Aluno */}
      {docAtivo && (
        <div id="relatorio-transferencia-print" className="aluno-declaracao-doc is-transferencia">
          <div className="aluno-horario-doc-header">
            <div className="aluno-horario-doc-brand">
              <img
                src={logoEscola}
                alt={`Logo da ${docAtivo.escola_origem_nome}`}
                onError={(e) => {
                  if (!e.currentTarget.src.endsWith(LOGO_PADRAO_SEMED)) {
                    e.currentTarget.src = LOGO_PADRAO_SEMED;
                  }
                }}
              />
              <h2>{docAtivo.escola_origem_nome || 'Escola'}</h2>
            </div>
            <div className="aluno-horario-doc-divider" />
            <div className="aluno-horario-doc-escola">
              <p><strong>ESCOLA:</strong> {docAtivo.escola_origem_nome}</p>
              <p><strong>ENDEREÇO:</strong> {escolaOrigem?.distrito || '—'}</p>
              <p><strong>INEP:</strong> {escolaOrigem?.inep || '—'}</p>
              <p><strong>DIRETOR(A):</strong> {diretorExibicao || '—'}</p>
              {secretarioExibicao && <p><strong>SECRETÁRIO(A):</strong> {secretarioExibicao}</p>}
              <p><strong>DATA EMISSÃO:</strong> {dataEmissao}</p>
            </div>
          </div>

          <div className="aluno-horario-doc-title">Guia de Transferência Escolar</div>

          <div className="aluno-horario-doc-aluno">
            <div className="row">
              <div className="cell w-matricula">
                <span>Matrícula</span>
                <strong>{docAtivo.aluno_matricula || '—'}</strong>
              </div>
              <div className="cell flex-1">
                <span>Nome do Aluno</span>
                <strong>{docAtivo.aluno_nome}</strong>
              </div>
              <div className="cell w-inep">
                <span>Nascimento</span>
                <strong>{formatDataBr(docAtivo.aluno_data_nascimento)}</strong>
              </div>
            </div>
            <div className="row">
              <div className="cell flex-1">
                <span>Turma de origem</span>
                <strong>{docAtivo.turma_origem_nome || '—'}</strong>
              </div>
              <div className="cell" style={{ width: '165px', flexShrink: 0 }}>
                <span>Protocolo</span>
                <strong style={{ whiteSpace: 'nowrap' }}>{docAtivo.protocolo}</strong>
              </div>
              <div className="cell" style={{ width: '195px', flexShrink: 0 }}>
                <span>Situação</span>
                <strong style={{ whiteSpace: 'nowrap' }}>{labelStatus(docAtivo.status)}</strong>
              </div>
            </div>
          </div>

          <div className="dec-corpo">
            <p className="dec-texto">
              Declaramos que o(a) estudante <strong>{docAtivo.aluno_nome}</strong>, nascido(a) em{' '}
              <strong>{formatDataBr(docAtivo.aluno_data_nascimento)}</strong>, matrícula{' '}
              <strong>{docAtivo.aluno_matricula || '—'}</strong>, possui guia de transferência registrada sob o protocolo{' '}
              <strong>{docAtivo.protocolo}</strong>, expedida pela unidade de ensino{' '}
              <strong>{docAtivo.escola_origem_nome}</strong> em <strong>{formatDataBr(docAtivo.data_transferencia)}</strong>.
            </p>

            <table className="dec-transfer">
              <tbody>
                <tr>
                  <th>Protocolo de transferência</th>
                  <td><strong>{docAtivo.protocolo}</strong></td>
                </tr>
                <tr>
                  <th>Matrícula do aluno</th>
                  <td><strong>{docAtivo.aluno_matricula || '—'}</strong></td>
                </tr>
                <tr>
                  <th>Data de nascimento</th>
                  <td><strong>{formatDataBr(docAtivo.aluno_data_nascimento)}</strong></td>
                </tr>
                <tr>
                  <th>Estabelecimento de origem</th>
                  <td>{docAtivo.escola_origem_nome} ({docAtivo.turma_origem_nome || '—'})</td>
                </tr>
                <tr>
                  <th>INEP da origem</th>
                  <td>{escolaOrigem?.inep || '—'}</td>
                </tr>
                <tr>
                  <th>Estabelecimento de destino</th>
                  <td>
                    {docAtivo.escola_destino_nome
                      ? `${docAtivo.escola_destino_nome} (${docAtivo.turma_destino_nome || '—'})`
                      : '________________________________'}
                  </td>
                </tr>
                <tr>
                  <th>Data da transferência</th>
                  <td>{formatDataBr(docAtivo.data_transferencia)}</td>
                </tr>
                <tr>
                  <th>Motivo da transferência</th>
                  <td>{docAtivo.motivo || '________________________________'}</td>
                </tr>
                <tr>
                  <th>Situação no sistema</th>
                  <td>{labelStatus(docAtivo.status)}</td>
                </tr>
              </tbody>
            </table>

            <p className="dec-texto" style={{ marginTop: 12 }}>
              <strong>Orientações para efetivar a matrícula na escola de destino:</strong> apresente este documento à secretaria da escola de destino informando o <strong>Protocolo ({docAtivo.protocolo})</strong>, a <strong>Matrícula ({docAtivo.aluno_matricula || '—'})</strong> e a <strong>Data de Nascimento ({formatDataBr(docAtivo.aluno_data_nascimento)})</strong>. Todas as notas e frequências lançadas na escola de origem permanecem preservadas no sistema e serão consolidadas automaticamente no boletim escolar do mesmo ano letivo após o recebimento.
            </p>
          </div>

          <div className="aluno-doc-assinaturas">
            <div className="aluno-doc-assinaturas-linhas">
              <div>
                <span className="dec-assinatura-linha" />
                <small>SECRETÁRIO(A)</small>
                <em>{secretarioExibicao || '—'}</em>
              </div>
              <div>
                <span className="dec-assinatura-linha" />
                <small>DIRETOR(A)</small>
                <em>{diretorExibicao || '—'}</em>
              </div>
            </div>
          </div>

          <p className="aluno-horario-doc-foot">
            Documento gerado pela Secretaria Escolar em {dataEmissao} às {horaEmissao} — DC Digital
          </p>
        </div>
      )}
    </div>
  );
}
