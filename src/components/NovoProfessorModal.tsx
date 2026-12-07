import React, { useState, useEffect } from 'react';
import { X, User, Mail, CreditCard, Phone, Activity, Briefcase, GraduationCap, LayoutGrid, KeyRound, Plus } from 'lucide-react';
import CampoSenha from './CampoSenha';
import { Modal } from './ui/UIPrimitives';

export interface NovoProfessorFormData {
  nome: string;
  email: string;
  cpf: string;
  telefone: string;
  senha?: string;
  status: string;
  vinculo: string;
  departamento: string;
  disciplinas: string[];
}

export interface ProfessorEditTarget {
  id?: string;
  nome?: string;
  email?: string;
  cpf?: string;
  telefone?: string;
  status?: string;
  vinculo?: string;
  departamento?: string;
  disciplinas?: string[];
}

interface NovoProfessorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (professor: NovoProfessorFormData) => void;
  professorParaEditar?: ProfessorEditTarget | null;
  editarCpf?: boolean;
}

const DEPARTAMENTOS = ['Geral', 'BIOLÓGICAS', 'HUMANAS', 'EXATAS', 'LINGUAGENS'];
const DISCIPLINAS = [
  'Português', 'Matemática', 'Ciências', 'História', 'Geografia',
  'Artes', 'Educação Física', 'Inglês', 'Ensino Religioso',
];

const NovoProfessorModal = React.memo(function NovoProfessorModal({
  isOpen,
  onClose,
  onSave,
  professorParaEditar,
  editarCpf = true,
}: NovoProfessorModalProps) {
  const [formData, setFormData] = useState({
    nome: '',
    email: '',
    cpf: '',
    telefone: '',
    senha: '',
    status: 'Ativo',
    vinculo: 'Efetivo',
    departamento: 'Geral',
    disciplinas: [] as string[],
  });

  const [novaDisciplina, setNovaDisciplina] = useState('');
  const [showNovaDisciplina, setShowNovaDisciplina] = useState(false);

  const handleAddCustomDisciplina = () => {
    if (novaDisciplina.trim() && !formData.disciplinas.includes(novaDisciplina.trim())) {
      setFormData((prev) => ({
        ...prev,
        disciplinas: [...prev.disciplinas, novaDisciplina.trim()],
      }));
      setNovaDisciplina('');
      setShowNovaDisciplina(false);
    }
  };

  useEffect(() => {
    if (professorParaEditar) {
      setFormData({
        nome: professorParaEditar.nome || '',
        email: professorParaEditar.email || '',
        cpf: professorParaEditar.cpf || '',
        telefone: professorParaEditar.telefone || '',
        senha: '',
        status: professorParaEditar.status || 'Ativo',
        vinculo: professorParaEditar.vinculo || 'Efetivo',
        departamento: professorParaEditar.departamento || 'Geral',
        disciplinas: professorParaEditar.disciplinas || [],
      });
    } else {
      setFormData({
        nome: '',
        email: '',
        cpf: '',
        telefone: '',
        senha: '',
        status: 'Ativo',
        vinculo: 'Efetivo',
        departamento: 'Geral',
        disciplinas: [],
      });
    }
  }, [professorParaEditar, isOpen]);

  const toggleDisciplina = (disc: string) => {
    setFormData((prev) => ({
      ...prev,
      disciplinas: prev.disciplinas.includes(disc)
        ? prev.disciplinas.filter((d) => d !== disc)
        : [...prev.disciplinas, disc],
    }));
  };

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
    onSave(formData);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={professorParaEditar ? 'Editar Professor' : 'Novo Professor'}
      icon={<GraduationCap size={18} />}
      size="lg"
      footer={
        <>
          <button type="button" onClick={onClose} className="dd-btn-secondary">
            Cancelar
          </button>
          <button type="submit" form="professor-form" className="dd-btn-primary">
            {professorParaEditar ? 'Salvar Alterações' : 'Salvar Professor'}
          </button>
        </>
      }
    >
      <form id="professor-form" onSubmit={handleSubmit} className="space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              Nome completo
            </label>
            <input
              type="text"
              required
              value={formData.nome}
              onChange={(e) => setFormData({ ...formData, nome: e.target.value })}
              className="dd-input"
              placeholder="Ex: João da Silva"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              E-mail
            </label>
            <input
              type="email"
              required
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              className="dd-input"
              placeholder="Ex: joao.silva@escola.com"
            />
          </div>

          {!editarCpf && professorParaEditar?.cpf && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
                CPF
              </label>
              <p className="dd-input bg-[var(--dd-surface-subtle)] text-[var(--dd-ink-secondary)] dd-tabular">
                {`***.***.***-${professorParaEditar.cpf.replace(/\D/g, '').slice(-3)}`}
              </p>
              <p className="text-[11px] text-[var(--dd-ink-muted)]">A correção do número completo fica com o administrador.</p>
            </div>
          )}

          {editarCpf && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
                CPF
              </label>
              <input
                type="text"
                required
                maxLength={14}
                value={formData.cpf}
                onChange={(e) => setFormData({ ...formData, cpf: formatCPF(e.target.value) })}
                className="dd-input dd-tabular"
                placeholder="000.000.000-00"
              />
            </div>
          )}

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

          {!professorParaEditar && (
            <div className="space-y-1.5 md:col-span-2">
              <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
                Senha de acesso
              </label>
              <CampoSenha
                value={formData.senha}
                onChange={(e) => setFormData({ ...formData, senha: e.target.value })}
                autoComplete="new-password"
                className="dd-input"
                placeholder="Deixe em branco para gerar uma senha temporária"
              />
              <p className="text-[11px] text-[var(--dd-ink-muted)]">
                Se ficar em branco, o sistema gera uma senha temporária e pede troca no primeiro acesso.
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <Briefcase className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              Vínculo
            </label>
            <select
              required
              value={formData.vinculo}
              onChange={(e) => setFormData({ ...formData, vinculo: e.target.value })}
              className="dd-select"
            >
              <option value="Efetivo">Efetivo</option>
              <option value="Temporário">Temporário</option>
              <option value="Substituto">Substituto</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <GraduationCap className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              Departamento / área
            </label>
            <select
              required
              value={formData.departamento}
              onChange={(e) => setFormData({ ...formData, departamento: e.target.value })}
              className="dd-select"
            >
              {DEPARTAMENTOS.map((dept) => (
                <option key={dept} value={dept}>{dept}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
            Status
          </label>
          <div className="flex gap-6">
            <label className="flex items-center gap-2 cursor-pointer text-sm text-[var(--dd-ink)]">
              <input
                type="radio"
                name="status_prof"
                checked={formData.status === 'Ativo'}
                onChange={() => setFormData({ ...formData, status: 'Ativo' })}
              />
              <span>Ativo</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-sm text-[var(--dd-ink)]">
              <input
                type="radio"
                name="status_prof"
                checked={formData.status === 'Inativo'}
                onChange={() => setFormData({ ...formData, status: 'Inativo' })}
              />
              <span>Inativo</span>
            </label>
          </div>
        </div>

        <div className="space-y-2.5 pt-2 border-t border-[var(--dd-border)]">
          <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
            <LayoutGrid className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
            Disciplinas que este professor ministra
          </label>
          <div className="flex flex-wrap gap-2 items-center">
            {Array.from(new Set([...DISCIPLINAS, ...formData.disciplinas])).map((disc) => {
              const isSelected = formData.disciplinas.includes(disc);
              return (
                <button
                  key={disc}
                  type="button"
                  onClick={() => toggleDisciplina(disc)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors border ${
                    isSelected
                      ? 'bg-[var(--dd-primary-solid)] border-[var(--dd-primary-solid)] text-[var(--dd-primary-fg)]'
                      : 'bg-[var(--dd-surface-subtle)] border-[var(--dd-border)] text-[var(--dd-ink-muted)] hover:border-[var(--dd-primary)] hover:text-[var(--dd-primary)]'
                  }`}
                >
                  {disc}
                </button>
              );
            })}

            {showNovaDisciplina ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={novaDisciplina}
                  onChange={(e) => setNovaDisciplina(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomDisciplina();
                    }
                  }}
                  placeholder="Nova disciplina..."
                  className="dd-input !min-h-8 !py-1 !px-3 w-36 !text-xs rounded-full"
                  autoFocus
                />
                <button
                  onClick={handleAddCustomDisciplina}
                  type="button"
                  className="dd-icon-button !w-7 !min-h-7 rounded-full bg-[var(--dd-primary-solid)] text-[var(--dd-primary-fg)] border-transparent"
                  aria-label="Confirmar disciplina"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => {
                    setShowNovaDisciplina(false);
                    setNovaDisciplina('');
                  }}
                  type="button"
                  className="dd-icon-button !w-7 !min-h-7 rounded-full"
                  aria-label="Cancelar"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowNovaDisciplina(true)}
                type="button"
                className="flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold border border-dashed border-[var(--dd-border-strong)] text-[var(--dd-ink-muted)] hover:text-[var(--dd-primary)] hover:border-[var(--dd-primary)]"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar
              </button>
            )}
          </div>
        </div>
      </form>
    </Modal>
  );
});

export default NovoProfessorModal;
