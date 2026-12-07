import React, { useState, useEffect } from 'react';
import { Building2, Users, Clock, Calendar } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { APP_CONFIG } from '../config/appConfig';
import { useToast } from './common/Toast';
import { Modal } from './ui/UIPrimitives';

export interface NovaTurmaFormData {
  escola_id: string;
  nome: string;
  turno: string;
  ano_letivo: string | number;
}

export interface TurmaEditTarget {
  id?: string;
  escola_id?: string;
  nome?: string;
  turno?: string;
  ano_letivo?: string | number;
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
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState({
    escola_id: '',
    nome: '',
    turno: 'Manhã',
    ano_letivo: new Date().getFullYear().toString(),
  });

  const fetchEscolas = React.useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('escolas')
      .select('id, nome')
      .eq('status', 'Ativa')
      .order('nome');

    if (!error && data) {
      setEscolas(data);
    }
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
      });
    } else {
      setFormData({
        escola_id: fixedEscolaId || (escolas.length > 0 ? escolas[0].id : ''),
        nome: '',
        turno: 'Manhã',
        ano_letivo: new Date().getFullYear().toString(),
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
