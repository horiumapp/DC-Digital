import React, { useState, useEffect, useMemo } from 'react';
import { Building2, Users, Clock, Calendar, Layers, ListTree } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { APP_CONFIG } from '../config/appConfig';
import { useToast } from './common/Toast';
import { Modal } from './ui/UIPrimitives';
import { carregarCatalogosPedagogicos } from '../services/catalogosPedagogicosService';
import { listarOfertasEscola, type OfertaEscola, type OrganizacaoPedagogica } from '../services/ofertasEscolaService';
import { listarSeriesDaTurma } from '../services/turmaSeriesService';
import {
  ETAPAS_PADRAO_FALLBACK,
  FASES_PADRAO_FALLBACK,
  MODALIDADES_PADRAO_FALLBACK,
  SERIES_PADRAO_FALLBACK,
  obterRegraDaTurma,
  type EtapaEnsino,
  type FaseEnsino,
  type ModalidadeEnsino,
  type SerieAno,
} from '../utils/regrasEnsino';

export interface NovaTurmaFormData {
  escola_id: string;
  nome: string;
  turno: string;
  ano_letivo: string | number;
  etapa_id?: string | null;
  fase_id?: string | null;
  modalidade_id?: string | null;
  organizacao_turma?: OrganizacaoPedagogica | null;
  oferta_escola_id?: string | null;
  regime_multisseriado?: boolean;
  series_ids?: string[];
}

export interface TurmaEditTarget {
  id?: string;
  escola_id?: string;
  nome?: string;
  turno?: string;
  ano_letivo?: string | number;
  etapa_id?: string | null;
  fase_id?: string | null;
  modalidade_id?: string | null;
  organizacao_turma?: OrganizacaoPedagogica | null;
  oferta_escola_id?: string | null;
  regime_multisseriado?: boolean;
}

interface EscolaSelectOption {
  id: string;
  nome: string;
}

interface NovaTurmaModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (turma: NovaTurmaFormData) => void;
  turmaParaEditar?: TurmaEditTarget | null;
  fixedEscolaId?: string;
}

export default function NovaTurmaModal({ isOpen, onClose, onSave, turmaParaEditar, fixedEscolaId }: NovaTurmaModalProps) {
  const { showWarning } = useToast();
  const [escolas, setEscolas] = useState<EscolaSelectOption[]>([]);
  const [etapas, setEtapas] = useState<EtapaEnsino[]>(ETAPAS_PADRAO_FALLBACK);
  const [fases, setFases] = useState<FaseEnsino[]>(FASES_PADRAO_FALLBACK);
  const [series, setSeries] = useState<SerieAno[]>(SERIES_PADRAO_FALLBACK);
  const [modalidades, setModalidades] = useState<ModalidadeEnsino[]>(MODALIDADES_PADRAO_FALLBACK);
  const [ofertasEscola, setOfertasEscola] = useState<OfertaEscola[]>([]);
  const [loading, setLoading] = useState(false);

  const [formData, setFormData] = useState<NovaTurmaFormData>({
    escola_id: '',
    nome: '',
    turno: 'Manhã',
    ano_letivo: new Date().getFullYear().toString(),
    etapa_id: '',
    fase_id: '',
    modalidade_id: 'REGULAR',
    organizacao_turma: 'SERIADA',
    oferta_escola_id: null,
    regime_multisseriado: false,
    series_ids: [],
  });

  const fetchInitial = React.useCallback(async () => {
    setLoading(true);
    const [escolasRes, catalogos] = await Promise.all([
      supabase
        .from('escolas')
        .select('id, nome')
        .eq('status', 'Ativa')
        .order('nome'),
      carregarCatalogosPedagogicos(),
    ]);

    if (!escolasRes.error && escolasRes.data) {
      setEscolas(escolasRes.data);
    }
    setEtapas(catalogos.etapas);
    setFases(catalogos.fases);
    setSeries(catalogos.series);
    setModalidades(catalogos.modalidades);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (isOpen) {
      void fetchInitial();
    }
  }, [isOpen, fetchInitial]);

  useEffect(() => {
    let cancelled = false;
    async function carregarOfertas() {
      if (!isOpen || !formData.escola_id) {
        setOfertasEscola([]);
        return;
      }
      try {
        const list = await listarOfertasEscola({ escolaId: formData.escola_id, apenasAtivas: true });
        if (!cancelled) setOfertasEscola(list);
      } catch {
        if (!cancelled) setOfertasEscola([]);
      }
    }
    void carregarOfertas();
    return () => {
      cancelled = true;
    };
  }, [isOpen, formData.escola_id]);

  useEffect(() => {
    let cancelled = false;
    async function inicializarFormulario() {
      if (turmaParaEditar) {
        const seriesExistentes = turmaParaEditar.id
          ? await listarSeriesDaTurma(turmaParaEditar.id).catch(() => [])
          : [];
        if (cancelled) return;
        const isMulti = Boolean(turmaParaEditar.regime_multisseriado) || turmaParaEditar.organizacao_turma === 'MULTISSERIADA';
        setFormData({
          escola_id: turmaParaEditar.escola_id || fixedEscolaId || (escolas.length > 0 ? escolas[0].id : ''),
          nome: turmaParaEditar.nome || '',
          turno: turmaParaEditar.turno || 'Manhã',
          ano_letivo: String(turmaParaEditar.ano_letivo || new Date().getFullYear()),
          etapa_id: turmaParaEditar.etapa_id || '',
          fase_id: turmaParaEditar.fase_id || '',
          modalidade_id: turmaParaEditar.modalidade_id || 'REGULAR',
          organizacao_turma: turmaParaEditar.organizacao_turma || (isMulti ? 'MULTISSERIADA' : 'SERIADA'),
          oferta_escola_id: turmaParaEditar.oferta_escola_id || null,
          regime_multisseriado: isMulti,
          series_ids: seriesExistentes,
        });
      } else {
        setFormData({
          escola_id: fixedEscolaId || (escolas.length > 0 ? escolas[0].id : ''),
          nome: '',
          turno: 'Manhã',
          ano_letivo: new Date().getFullYear().toString(),
          etapa_id: '',
          fase_id: '',
          modalidade_id: 'REGULAR',
          organizacao_turma: 'SERIADA',
          oferta_escola_id: null,
          regime_multisseriado: false,
          series_ids: [],
        });
      }
    }
    if (isOpen) {
      void inicializarFormulario();
    }
    return () => {
      cancelled = true;
    };
  }, [turmaParaEditar, isOpen, escolas, fixedEscolaId]);

  const etapasDisponiveis = useMemo(() => {
    if (ofertasEscola.length === 0) return etapas;
    const idsOferta = new Set(ofertasEscola.map((o) => o.etapa_id));
    const filtradas = etapas.filter((e) => idsOferta.has(e.id));
    return filtradas.length > 0 ? filtradas : etapas;
  }, [etapas, ofertasEscola]);

  const fasesDisponiveis = useMemo(() => {
    if (!formData.etapa_id) return [];
    const porEtapa = fases.filter((f) => f.etapa_id === formData.etapa_id || f.codigo_legado === formData.etapa_id);
    return porEtapa;
  }, [fases, formData.etapa_id]);

  const modalidadesDisponiveis = useMemo(() => {
    if (ofertasEscola.length === 0 || !formData.etapa_id) return modalidades;
    const idsOferta = new Set(
      ofertasEscola
        .filter((o) => o.etapa_id === formData.etapa_id)
        .map((o) => o.modalidade_id),
    );
    const filtradas = modalidades.filter((m) => idsOferta.has(m.id));
    return filtradas.length > 0 ? filtradas : modalidades;
  }, [modalidades, ofertasEscola, formData.etapa_id]);

  const seriesDisponiveis = useMemo(() => {
    if (formData.fase_id) {
      return series.filter((s) => s.fase_id === formData.fase_id);
    }
    if (formData.etapa_id) {
      return series.filter((s) => s.etapa_id === formData.etapa_id);
    }
    return [];
  }, [series, formData.etapa_id, formData.fase_id]);

  const isMultisseriada = formData.organizacao_turma === 'MULTISSERIADA' || Boolean(formData.regime_multisseriado);

  const regraResolvida = useMemo(
    () =>
      obterRegraDaTurma({
        nome: formData.nome,
        etapa_id: formData.etapa_id || null,
        modalidade_id: formData.modalidade_id || 'REGULAR',
      }),
    [formData.nome, formData.etapa_id, formData.modalidade_id],
  );

  const handleToggleSerie = (serieId: string) => {
    setFormData((prev) => {
      const atual = prev.series_ids ?? [];
      if (atual.includes(serieId)) {
        return { ...prev, series_ids: atual.filter((id) => id !== serieId) };
      }
      return { ...prev, series_ids: [...atual, serieId] };
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.escola_id) {
      showWarning('Por favor, selecione uma escola para essa turma.');
      return;
    }
    const ofertaCorrespondente = ofertasEscola.find(
      (o) =>
        o.etapa_id === formData.etapa_id &&
        o.modalidade_id === formData.modalidade_id &&
        (!o.fase_id || o.fase_id === formData.fase_id),
    );
    onSave({
      ...formData,
      oferta_escola_id: ofertaCorrespondente?.id ?? formData.oferta_escola_id ?? null,
      regime_multisseriado: isMultisseriada,
      organizacao_turma: formData.organizacao_turma || (isMultisseriada ? 'MULTISSERIADA' : 'SERIADA'),
    });
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={turmaParaEditar ? 'Editar Turma' : 'Nova Turma'}
      icon={<Users size={18} />}
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className="dd-btn-secondary">
            Cancelar
          </button>
          <button
            type="submit"
            form="turma-modal-form"
            disabled={!formData.escola_id}
            className="dd-btn-primary"
          >
            {turmaParaEditar ? 'Salvar Alterações' : 'Criar Turma'}
          </button>
        </>
      }
    >
      <form id="turma-modal-form" onSubmit={handleSubmit} className="space-y-4">
        {/* 1. Escola */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
            1. Escola pertencente
          </label>
          <select
            required
            disabled={loading || !!fixedEscolaId}
            value={formData.escola_id}
            onChange={(e) => setFormData({ ...formData, escola_id: e.target.value, etapa_id: '', fase_id: '', series_ids: [] })}
            className="dd-select disabled:opacity-60"
          >
            {loading ? (
              <option value="">Carregando escolas...</option>
            ) : escolas.length === 0 ? (
              <option value="">Nenhuma escola Ativa encontrada</option>
            ) : (
              <>
                <option value="" disabled>Selecione a Escola</option>
                {escolas.map((escola) => (
                  <option key={escola.id} value={escola.id}>{escola.nome}</option>
                ))}
              </>
            )}
          </select>
        </div>

        {/* Nome da turma */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
            Nome da turma
          </label>
          <input
            type="text"
            required
            value={formData.nome}
            onChange={(e) => setFormData({ ...formData, nome: e.target.value })}
            className="dd-input"
            placeholder="Ex: 3º Ano A ou Multisseriada 1º ao 3º"
          />
        </div>

        {/* 2. Etapa e 3. Fase */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="turma-etapa" className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              2. Etapa de ensino
            </label>
            <select
              id="turma-etapa"
              value={formData.etapa_id || ''}
              onChange={(e) => {
                const novaEtapa = e.target.value;
                const primeiraFase = fases.find((f) => f.etapa_id === novaEtapa || f.codigo_legado === novaEtapa);
                setFormData({
                  ...formData,
                  etapa_id: novaEtapa,
                  fase_id: primeiraFase?.id || '',
                  series_ids: [],
                });
              }}
              className="dd-select"
            >
              <option value="">Padrão (inferir pelo nome)</option>
              {etapasDisponiveis.map((etapa) => (
                <option key={etapa.id} value={etapa.id}>{etapa.nome}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="turma-fase" className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <ListTree className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              3. Fase de ensino
            </label>
            <select
              id="turma-fase"
              disabled={!formData.etapa_id || fasesDisponiveis.length === 0}
              value={formData.fase_id || ''}
              onChange={(e) => setFormData({ ...formData, fase_id: e.target.value, series_ids: [] })}
              className="dd-select disabled:opacity-60"
            >
              <option value="">Selecione a fase</option>
              {fasesDisponiveis.map((fase) => (
                <option key={fase.id} value={fase.id}>{fase.nome}</option>
              ))}
            </select>
          </div>
        </div>

        {/* 4. Modalidade e 5. Organização */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="turma-modalidade" className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              4. Modalidade
            </label>
            <select
              id="turma-modalidade"
              value={formData.modalidade_id || 'REGULAR'}
              onChange={(e) => setFormData({ ...formData, modalidade_id: e.target.value })}
              className="dd-select"
            >
              {modalidadesDisponiveis.map((mod) => (
                <option key={mod.id} value={mod.id}>{mod.nome}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="turma-organizacao" className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              5. Organização da turma
            </label>
            <select
              id="turma-organizacao"
              value={formData.organizacao_turma || 'SERIADA'}
              onChange={(e) => {
                const org = e.target.value as OrganizacaoPedagogica;
                const multi = org === 'MULTISSERIADA';
                setFormData((prev) => ({
                  ...prev,
                  organizacao_turma: org,
                  regime_multisseriado: multi,
                  series_ids: multi ? prev.series_ids : (prev.series_ids || []).slice(0, 1),
                }));
              }}
              className="dd-select"
            >
              <option value="SERIADA">Seriada</option>
              <option value="MULTISSERIADA">Multisseriada</option>
              <option value="CICLOS">Por ciclos</option>
              <option value="ALTERNANCIA">Alternância</option>
              <option value="EJA">EJA</option>
            </select>
          </div>
        </div>

        {/* 6. Séries/anos atendidos */}
        {seriesDisponiveis.length > 0 && (
          <div className="space-y-2 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-3.5">
            <span className="block text-xs font-semibold text-[var(--dd-ink)]">
              6. Séries/anos atendidos {isMultisseriada ? '(selecione mais de uma)' : '(opcional)'}
            </span>
            {isMultisseriada ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {seriesDisponiveis.map((serie) => {
                  const checked = (formData.series_ids ?? []).includes(serie.id);
                  return (
                    <label
                      key={serie.id}
                      className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--dd-border)] bg-[var(--dd-surface)] px-2.5 py-1.5 text-xs text-[var(--dd-ink)]"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleSerie(serie.id)}
                      />
                      {serie.nome}
                    </label>
                  );
                })}
              </div>
            ) : (
              <select
                value={formData.series_ids?.[0] || ''}
                onChange={(e) => setFormData({ ...formData, series_ids: e.target.value ? [e.target.value] : [] })}
                className="dd-select h-9 text-sm"
                aria-label="Série ou ano da turma"
              >
                <option value="">Não especificado</option>
                {seriesDisponiveis.map((serie) => (
                  <option key={serie.id} value={serie.id}>{serie.nome}</option>
                ))}
              </select>
            )}
          </div>
        )}

        {/* 7. Turno e 8. Ano letivo */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              7. Turno
            </label>
            <select
              required
              value={formData.turno}
              onChange={(e) => setFormData({ ...formData, turno: e.target.value })}
              className="dd-select"
            >
              <option value="Manhã">Manhã</option>
              <option value="Tarde">Tarde</option>
              <option value="Noite">Noite</option>
              <option value="Integral">Integral</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              8. Ano letivo
            </label>
            <input
              type="text"
              required
              maxLength={4}
              value={formData.ano_letivo}
              onChange={(e) => setFormData({ ...formData, ano_letivo: e.target.value.replace(/\D/g, '') })}
              className="dd-input dd-tabular"
              placeholder={`Ex: ${APP_CONFIG.YEAR}`}
            />
          </div>
        </div>

        {/* 9. Prévia da regra de avaliação */}
        <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-3.5 py-2.5 text-xs text-[var(--dd-ink-muted)]">
          <span className="font-semibold text-[var(--dd-ink)]">9. Regra de avaliação prevista:</span>{' '}
          {regraResolvida.tipo_periodo} • {regraResolvida.tipo_avaliacao} • Média {regraResolvida.media_aprovacao} • Freq. mín. {regraResolvida.frequencia_minima}%
        </div>
      </form>
    </Modal>
  );
}
