import React, { useState, useEffect } from 'react';
import { Building2, Users, Clock, Calendar, Layers } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { APP_CONFIG } from '../config/appConfig';
import { useToast } from './common/Toast';
import { Modal } from './ui/UIPrimitives';
import { carregarCatalogosEnsino } from '../services/regrasEnsinoService';
import {
  ETAPAS_PADRAO_FALLBACK,
  MODALIDADES_PADRAO_FALLBACK,
  type EtapaEnsino,
  type ModalidadeEnsino,
} from '../utils/regrasEnsino';

export interface NovaTurmaFormData {
  escola_id: string;
  nome: string;
  turno: string;
  ano_letivo: string | number;
  etapa_id?: string | null;
  modalidade_id?: string | null;
  regime_multisseriado?: boolean;
}

export interface TurmaEditTarget {
  id?: string;
  escola_id?: string;
  nome?: string;
  turno?: string;
  ano_letivo?: string | number;
  etapa_id?: string | null;
  modalidade_id?: string | null;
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
  const [modalidades, setModalidades] = useState<ModalidadeEnsino[]>(MODALIDADES_PADRAO_FALLBACK);
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState<NovaTurmaFormData>({
    escola_id: '',
    nome: '',
    turno: 'Manhã',
    ano_letivo: new Date().getFullYear().toString(),
    etapa_id: '',
    modalidade_id: 'REGULAR',
    regime_multisseriado: false,
  });

  const fetchEscolas = React.useCallback(async () => {
    setLoading(true);
    const [escolasRes, catalogos] = await Promise.all([
      supabase
        .from('escolas')
        .select('id, nome')
        .eq('status', 'Ativa')
        .order('nome'),
      carregarCatalogosEnsino(),
    ]);

    if (!escolasRes.error && escolasRes.data) {
      setEscolas(escolasRes.data);
    }
    setEtapas(catalogos.etapas);
    setModalidades(catalogos.modalidades);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (isOpen) {
      fetchEscolas();
    }
  }, [isOpen, fetchEscolas]);

  useEffect(() => {
    if (turmaParaEditar) {
      setFormData({
        escola_id: turmaParaEditar.escola_id || fixedEscolaId || (escolas.length > 0 ? escolas[0].id : ''),
        nome: turmaParaEditar.nome || '',
        turno: turmaParaEditar.turno || 'Manhã',
        ano_letivo: String(turmaParaEditar.ano_letivo || new Date().getFullYear()),
        etapa_id: turmaParaEditar.etapa_id || '',
        modalidade_id: turmaParaEditar.modalidade_id || 'REGULAR',
        regime_multisseriado: Boolean(turmaParaEditar.regime_multisseriado),
      });
    } else {
      setFormData({
        escola_id: fixedEscolaId || (escolas.length > 0 ? escolas[0].id : ''),
        nome: '',
        turno: 'Manhã',
        ano_letivo: new Date().getFullYear().toString(),
        etapa_id: 'FUNDAMENTAL_I',
        modalidade_id: 'REGULAR',
        regime_multisseriado: false,
      });
    }
  }, [turmaParaEditar, isOpen, escolas, fixedEscolaId]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.escola_id) {
      showWarning('Por favor, selecione uma escola para essa turma.');
      return;
    }
    onSave(formData);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={turmaParaEditar ? 'Editar Turma' : 'Nova Turma'}
      icon={<Users size={18} />}
      size="sm"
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
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
            Escola pertencente
          </label>
          <select
            required
            disabled={loading || !!fixedEscolaId}
            value={formData.escola_id}
            onChange={(e) => setFormData({ ...formData, escola_id: e.target.value })}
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
            placeholder="Ex: 9º Ano A"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="turma-etapa" className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              Etapa de ensino
            </label>
            <select
              id="turma-etapa"
              value={formData.etapa_id || ''}
              onChange={(e) => setFormData({ ...formData, etapa_id: e.target.value })}
              className="dd-select"
            >
              <option value="">Padrão (inferir pelo nome)</option>
              {etapas.map((etapa) => (
                <option key={etapa.id} value={etapa.id}>{etapa.nome}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="turma-modalidade" className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              Modalidade
            </label>
            <select
              id="turma-modalidade"
              value={formData.modalidade_id || 'REGULAR'}
              onChange={(e) => setFormData({ ...formData, modalidade_id: e.target.value })}
              className="dd-select"
            >
              {modalidades.map((mod) => (
                <option key={mod.id} value={mod.id}>{mod.nome}</option>
              ))}
            </select>
          </div>
        </div>

        <label className="flex items-center justify-between gap-3 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-3.5 py-2.5 cursor-pointer">
          <div>
            <span className="block text-xs font-semibold text-[var(--dd-ink)]">Turma multisseriada</span>
            <span className="block text-[11px] text-[var(--dd-ink-muted)]">Marque se a turma reúne alunos de séries/anos diferentes</span>
          </div>
          <input
            type="checkbox"
            checked={Boolean(formData.regime_multisseriado)}
            onChange={(e) => setFormData({ ...formData, regime_multisseriado: e.target.checked })}
            className="h-4 w-4 rounded border-[var(--dd-border-strong)] text-[var(--dd-primary)] focus:ring-[var(--dd-primary)]"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              Turno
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
              Ano letivo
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
      </form>
    </Modal>
  );
}
