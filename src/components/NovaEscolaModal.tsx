import React, { useState, useEffect } from 'react';
import { Building2, MapPin, Hash, User, UserCheck, Activity, Image as ImageIcon } from 'lucide-react';
import logosLocais from '../config/logos.json';
import { getEscolaLogo, findSuggestedLogo } from '../utils/escolaUtils';
import { Modal } from './ui/UIPrimitives';

export interface NovaEscolaData {
  nome: string;
  localizacao: string;
  inep: string;
  gestor: string;
  secretario?: string;
  ativo: boolean;
  logo_url: string;
}

export interface EscolaEditTarget {
  id?: string;
  nome?: string;
  distrito?: string;
  inep?: string;
  diretor?: string;
  secretario?: string;
  status?: string;
  logo_url?: string;
}

interface NovaEscolaModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (escola: NovaEscolaData) => void | Promise<void>;
  escolaParaEditar?: EscolaEditTarget | null;
}

export default function NovaEscolaModal({ isOpen, onClose, onSave, escolaParaEditar }: NovaEscolaModalProps) {
  const [formData, setFormData] = useState({
    nome: '',
    localizacao: '',
    inep: '',
    gestor: '',
    secretario: '',
    ativo: true,
    logo_url: '',
  });

  useEffect(() => {
    if (escolaParaEditar) {
      const suggested = findSuggestedLogo(escolaParaEditar.nome) || '';
      setFormData({
        nome: escolaParaEditar.nome || '',
        localizacao: escolaParaEditar.distrito || '',
        inep: escolaParaEditar.inep || '',
        gestor: escolaParaEditar.diretor || '',
        secretario: escolaParaEditar.secretario || '',
        ativo: escolaParaEditar.status === 'Ativa',
        logo_url: escolaParaEditar.logo_url || suggested,
      });
    } else {
      setFormData({
        nome: '',
        localizacao: '',
        inep: '',
        gestor: '',
        secretario: '',
        ativo: true,
        logo_url: '',
      });
    }
  }, [escolaParaEditar, isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await onSave(formData);
      setFormData({
        nome: '',
        localizacao: '',
        inep: '',
        gestor: '',
        secretario: '',
        ativo: true,
        logo_url: '',
      });
      onClose();
    } catch {
      // Erro já tratado pelo componente pai
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={escolaParaEditar ? 'Editar Escola' : 'Nova Escola'}
      icon={<Building2 size={18} />}
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className="dd-btn-secondary">
            Cancelar
          </button>
          <button type="submit" form="escola-modal-form" className="dd-btn-primary">
            {escolaParaEditar ? 'Salvar Alterações' : 'Salvar Escola'}
          </button>
        </>
      }
    >
      <form id="escola-modal-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
            Nome da escola
          </label>
          <input
            type="text"
            required
            value={formData.nome}
            onChange={(e) => {
              const novoNome = e.target.value;
              const suggested = findSuggestedLogo(novoNome);
              setFormData((prev) => ({
                ...prev,
                nome: novoNome,
                logo_url: !prev.logo_url && suggested ? suggested : prev.logo_url,
              }));
            }}
            className="dd-input"
            placeholder="Ex: E.M.E.F. Machado de Assis"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              Localização
            </label>
            <input
              type="text"
              required
              value={formData.localizacao}
              onChange={(e) => setFormData({ ...formData, localizacao: e.target.value })}
              className="dd-input"
              placeholder="Ex: Centro"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <Hash className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              INEP
            </label>
            <input
              type="text"
              required
              value={formData.inep}
              onChange={(e) => setFormData({ ...formData, inep: e.target.value })}
              className="dd-input dd-tabular"
              placeholder="Código INEP"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              Gestor(a)
              {!formData.ativo && (
                <span className="text-[11px] font-normal text-[var(--dd-ink-muted)]">(opcional)</span>
              )}
            </label>
            <input
              type="text"
              required={formData.ativo}
              value={formData.gestor}
              onChange={(e) => setFormData({ ...formData, gestor: e.target.value })}
              className="dd-input"
              placeholder="Nome do diretor(a)"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              Secretário(a) escolar
            </label>
            <input
              type="text"
              value={formData.secretario}
              onChange={(e) => setFormData({ ...formData, secretario: e.target.value })}
              className="dd-input"
              placeholder="Nome do secretário(a)"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
              Logo da escola
            </label>
            <span className="text-[11px] text-[var(--dd-ink-muted)]">Local ou URL</span>
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-2.5 items-center">
            <select
              value={formData.logo_url}
              onChange={(e) => setFormData({ ...formData, logo_url: e.target.value })}
              className="dd-select"
            >
              <option value="">Sem Logo (Padrão: semed.png)</option>
              <optgroup label="Logos Locais (Pasta Public)">
                {logosLocais.map((logo) => (
                  <option key={logo} value={logo}>
                    {logo.replace('/', '')}
                  </option>
                ))}
              </optgroup>
            </select>
            <div
              className="w-10 h-10 border border-[var(--dd-border)] rounded-lg p-1 flex items-center justify-center bg-white shrink-0"
              title="Pré-visualização do logo"
            >
              <img
                src={getEscolaLogo({ logo_url: formData.logo_url, nome: formData.nome })}
                alt="Preview"
                className="max-w-full max-h-full object-contain"
                onError={(e) => {
                  if (!e.currentTarget.src.endsWith('/semed.png')) {
                    e.currentTarget.src = '/semed.png';
                  }
                }}
              />
            </div>
          </div>
          <input
            type="text"
            value={formData.logo_url.startsWith('/') ? '' : formData.logo_url}
            onChange={(e) => setFormData({ ...formData, logo_url: e.target.value })}
            className="dd-input text-xs"
            placeholder="Ou cole uma URL externa aqui..."
          />
        </div>

        <div className="space-y-1.5 pt-1">
          <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
            Status
          </label>
          <div className="flex gap-5">
            <label className="flex items-center gap-2 cursor-pointer text-sm text-[var(--dd-ink)]">
              <input
                type="radio"
                name="status"
                checked={formData.ativo === true}
                onChange={() => setFormData({ ...formData, ativo: true })}
              />
              <span>Ativa</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-sm text-[var(--dd-ink)]">
              <input
                type="radio"
                name="status"
                checked={formData.ativo === false}
                onChange={() => setFormData({ ...formData, ativo: false })}
              />
              <span>Inativa</span>
            </label>
          </div>
        </div>
      </form>
    </Modal>
  );
}
