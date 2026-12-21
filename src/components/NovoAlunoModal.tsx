import React, { useState, useEffect } from 'react';
import { User, Calendar, CreditCard, Users, Phone, MapPin, Activity, Building2, BookOpen } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useToast } from './common/Toast';
import { validarCPF } from '../utils/cpfUtils';
import { Modal } from './ui/UIPrimitives';

export interface NovoAlunoFormData {
  escola_id: string;
  turma_id: string;
  nome: string;
  dataNascimento?: string;
  data_nascimento?: string;
  cpf: string;
  sexo: string;
  raca_cor: string;
  nomeResponsavel?: string;
  nome_responsavel?: string;
  telefone: string;
  endereco?: string;
  status: string;
}

export interface AlunoEditTarget {
  id?: string;
  escola_id?: string;
  turma_id?: string;
  nome?: string;
  dataNascimento?: string;
  data_nascimento?: string;
  cpf?: string;
  sexo?: string;
  raca_cor?: string | null;
  nomeResponsavel?: string;
  nome_responsavel?: string;
  telefone?: string;
  endereco?: string;
  status?: string;
}

interface SelectOption {
  id: string;
  nome: string;
  turno?: string;
}

interface NovoAlunoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (aluno: NovoAlunoFormData) => void;
  alunoParaEditar?: AlunoEditTarget | null;
  fixedEscolaId?: string;
}

const NovoAlunoModal = React.memo(function NovoAlunoModal({ isOpen, onClose, onSave, alunoParaEditar, fixedEscolaId }: NovoAlunoModalProps) {
  const { showError } = useToast();
  const [escolas, setEscolas] = useState<SelectOption[]>([]);
  const [turmas, setTurmas] = useState<SelectOption[]>([]);
  const [loadingEscolas, setLoadingEscolas] = useState(false);
  const [loadingTurmas, setLoadingTurmas] = useState(false);

  const [formData, setFormData] = useState({
    escola_id: '',
    turma_id: '',
    nome: '',
    dataNascimento: '',
    cpf: '',
    sexo: '',
    raca_cor: '',
    nomeResponsavel: '',
    telefone: '',
    endereco: '',
    status: 'Ativo',
  });

  const fetchEscolas = React.useCallback(async () => {
    setLoadingEscolas(true);
    const { data } = await supabase.from('escolas').select('id, nome').eq('status', 'Ativa').order('nome');
    if (data) setEscolas(data);
    setLoadingEscolas(false);
  }, []);

  useEffect(() => {
    if (isOpen) {
      fetchEscolas();
    }
  }, [isOpen, fetchEscolas]);

  const fetchTurmas = React.useCallback(async (escolaId: string) => {
    setLoadingTurmas(true);
    const { data } = await supabase.from('turmas').select('id, nome, turno').eq('escola_id', escolaId).order('nome');
    if (data) setTurmas(data);
    setLoadingTurmas(false);
  }, []);

  useEffect(() => {
    if (formData.escola_id) {
      fetchTurmas(formData.escola_id);
    } else {
      setTurmas([]);
    }
  }, [formData.escola_id, fetchTurmas]);

  useEffect(() => {
    if (alunoParaEditar) {
      setFormData({
        escola_id: alunoParaEditar.escola_id || '',
        turma_id: alunoParaEditar.turma_id || '',
        nome: alunoParaEditar.nome || '',
        dataNascimento: alunoParaEditar.dataNascimento || alunoParaEditar.data_nascimento || '',
        cpf: alunoParaEditar.cpf || '',
        sexo: alunoParaEditar.sexo || '',
        raca_cor: alunoParaEditar.raca_cor || '',
        nomeResponsavel: alunoParaEditar.nomeResponsavel || alunoParaEditar.nome_responsavel || '',
        telefone: alunoParaEditar.telefone || '',
        endereco: alunoParaEditar.endereco || '',
        status: alunoParaEditar.status || 'Ativo',
      });
    } else {
      setFormData({
        escola_id: fixedEscolaId || (escolas.length === 1 ? escolas[0].id : ''),
        turma_id: '',
        nome: '',
        dataNascimento: '',
        cpf: '',
        sexo: '',
        raca_cor: '',
        nomeResponsavel: '',
        telefone: '',
        endereco: '',
        status: 'Ativo',
      });
    }
  }, [alunoParaEditar, isOpen, escolas, fixedEscolaId]);

  const formatCPF = (value: string) => {
    return value
      .replace(/\D/g, '')
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d{1,2})/, '$1-$2')
      .replace(/(-\d{2})\d+?$/, '$1');
  };

  const formatTelefone = (value: string) => {
    return value
      .replace(/\D/g, '')
      .replace(/(\d{2})(\d)/, '($1) $2')
      .replace(/(\d{5})(\d)/, '$1-$2')
      .replace(/(-\d{4})\d+?$/, '$1');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.escola_id) {
      showError('Selecione uma Escola antes de continuar.');
      return;
    }
    if (!formData.turma_id) {
      showError('Selecione uma Turma antes de continuar.');
      return;
    }
    const cpfOriginal = alunoParaEditar?.cpf || '';
    const cpfFoiAlterado = formData.cpf !== cpfOriginal;
    if (formData.cpf && cpfFoiAlterado && !validarCPF(formData.cpf)) {
      showError('CPF inválido. Verifique os dígitos e tente novamente.');
      return;
    }
    onSave({
      ...formData,
      data_nascimento: formData.dataNascimento,
      nome_responsavel: formData.nomeResponsavel,
    });
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={alunoParaEditar ? 'Editar Aluno' : 'Novo Aluno'}
      icon={<User size={18} />}
      size="lg"
      footer={
        <>
          <button type="button" onClick={onClose} className="dd-btn-secondary">
            Cancelar
          </button>
          <button type="submit" form="aluno-form" className="dd-btn-primary">
            {alunoParaEditar ? 'Salvar Alterações' : 'Salvar Aluno'}
          </button>
        </>
      }
    >
      <form id="aluno-form" onSubmit={handleSubmit} className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[var(--dd-surface-subtle)] p-4 rounded-xl border border-[var(--dd-border)]">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-[var(--dd-primary)]" />
              Escola
            </label>
            <select
              required
              disabled={loadingEscolas}
              value={formData.escola_id}
              onChange={(e) => setFormData({ ...formData, escola_id: e.target.value, turma_id: '' })}
              className="dd-select"
            >
              <option value="" disabled>Selecione a Escola</option>
              {escolas.map((escola) => (
                <option key={escola.id} value={escola.id}>{escola.nome}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-[var(--dd-primary)]" />
              Turma destinada
            </label>
            <select
              required
              disabled={!formData.escola_id || loadingTurmas}
              value={formData.turma_id}
              onChange={(e) => setFormData({ ...formData, turma_id: e.target.value })}
              className="dd-select"
            >
              <option value="" disabled>Selecione uma Escola antes</option>
              {turmas.map((turma) => (
                <option key={turma.id} value={turma.id}>{turma.nome} ({turma.turno})</option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
            <User className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
            Nome completo do aluno
          </label>
          <input
            type="text"
            required
            value={formData.nome}
            onChange={(e) => setFormData({ ...formData, nome: e.target.value })}
            className="dd-input"
            placeholder="Ex: Ana Maria Santos"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              Data de nascimento
            </label>
            <input
              type="date"
              required
              value={formData.dataNascimento}
              onChange={(e) => setFormData({ ...formData, dataNascimento: e.target.value })}
              className="dd-input dd-tabular"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <CreditCard className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              CPF <span className="font-normal text-[var(--dd-ink-muted)]">(Opcional)</span>
            </label>
            <input
              type="text"
              maxLength={14}
              value={formData.cpf}
              onChange={(e) => setFormData({ ...formData, cpf: formatCPF(e.target.value) })}
              className="dd-input dd-tabular"
              placeholder="000.000.000-00"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              Sexo <span className="font-normal text-[var(--dd-ink-muted)]">(Opcional)</span>
            </label>
            <select
              value={formData.sexo}
              onChange={(e) => setFormData({ ...formData, sexo: e.target.value })}
              className="dd-select"
            >
              <option value="">Selecione...</option>
              <option value="Feminino">Feminino</option>
              <option value="Masculino">Masculino</option>
              <option value="Outro">Outro</option>
              <option value="Prefiro não informar">Prefiro não informar</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              Raça / Cor <span className="font-normal text-[var(--dd-ink-muted)]">(Opcional)</span>
            </label>
            <select
              value={formData.raca_cor}
              onChange={(e) => setFormData({ ...formData, raca_cor: e.target.value })}
              className="dd-select"
            >
              <option value="">Selecione...</option>
              <option value="Branca">Branca</option>
              <option value="Preta">Preta</option>
              <option value="Parda">Parda</option>
              <option value="Amarela">Amarela</option>
              <option value="Indígena">Indígena</option>
              <option value="Não declarada">Não declarada</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              Status da matrícula
            </label>
            <div className="flex items-center gap-5 pt-2">
              <label className="flex items-center gap-2 cursor-pointer text-sm text-[var(--dd-ink)]">
                <input
                  type="radio"
                  name="status_aluno"
                  checked={formData.status === 'Ativo'}
                  onChange={() => setFormData({ ...formData, status: 'Ativo' })}
                />
                <span>Ativo</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-sm text-[var(--dd-ink)]">
                <input
                  type="radio"
                  name="status_aluno"
                  checked={formData.status === 'Inativo'}
                  onChange={() => setFormData({ ...formData, status: 'Inativo' })}
                />
                <span>Inativo</span>
              </label>
            </div>
          </div>
        </div>

        <div className="space-y-4 pt-4 border-t border-[var(--dd-border)]">
          <h3 className="text-sm font-bold text-[var(--dd-ink)]">Informações de contato / filiação</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
                Nome do responsável
              </label>
              <input
                type="text"
                required
                value={formData.nomeResponsavel}
                onChange={(e) => setFormData({ ...formData, nomeResponsavel: e.target.value })}
                className="dd-input"
                placeholder="Ex: Carlos Silva"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
                Telefone
              </label>
              <input
                type="tel"
                required
                maxLength={15}
                value={formData.telefone}
                onChange={(e) => setFormData({ ...formData, telefone: formatTelefone(e.target.value) })}
                className="dd-input dd-tabular"
                placeholder="(00) 00000-0000"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              Endereço completo
            </label>
            <input
              type="text"
              required
              value={formData.endereco}
              onChange={(e) => setFormData({ ...formData, endereco: e.target.value })}
              className="dd-input"
              placeholder="Rua, Número, Bairro, Cidade"
            />
          </div>
        </div>
      </form>
    </Modal>
  );
});

export default NovoAlunoModal;
