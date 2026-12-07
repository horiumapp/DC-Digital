import React, { useEffect, useState } from 'react';
import { FileText, Trash2 } from 'lucide-react';
import { useToast } from './common/Toast';
import {
  lancarAtestadoMedico,
  listarAtestadosDoAluno,
  removerAtestadoMedico,
  type AtestadoMedico,
} from '../services/atestadoService';
import { AlertBanner, Modal } from './ui/UIPrimitives';

interface AtestadoMedicoModalProps {
  aluno: { id: string; nome: string; escolaId: string } | null;
  onClose: () => void;
}

function formatarDia(iso: string): string {
  const [ano, mes, dia] = iso.split('-');
  if (!ano || !mes || !dia) return iso;
  return `${dia}/${mes}/${ano}`;
}

export default function AtestadoMedicoModal({ aluno, onClose }: AtestadoMedicoModalProps) {
  const { showError, showSuccess } = useToast();
  const [inicio, setInicio] = useState('');
  const [fim, setFim] = useState('');
  const [observacao, setObservacao] = useState('');
  const [lista, setLista] = useState<AtestadoMedico[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [falhaCarga, setFalhaCarga] = useState(false);
  const alunoId = aluno?.id ?? null;

  useEffect(() => {
    if (!alunoId) return;
    let ativo = true;
    setFalhaCarga(false);
    setLista([]);
    listarAtestadosDoAluno(alunoId)
      .then((registros) => {
        if (ativo) setLista(registros);
      })
      .catch(() => {
        if (ativo) setFalhaCarga(true);
      });
    return () => {
      ativo = false;
    };
  }, [alunoId]);

  if (!aluno) return null;

  const salvar = async () => {
    if (!inicio || !fim) {
      showError('Informe o início e o fim do atestado.');
      return;
    }
    if (fim < inicio) {
      showError('A data final não pode ser anterior à data inicial.');
      return;
    }
    setSalvando(true);
    try {
      await lancarAtestadoMedico({
        alunoId: aluno.id,
        escolaId: aluno.escolaId,
        dataInicio: inicio,
        dataFim: fim,
        observacao,
      });
      setLista(await listarAtestadosDoAluno(aluno.id));
      setInicio('');
      setFim('');
      setObservacao('');
      showSuccess('Atestado registrado. A chamada desses dias fica como falta justificada.');
    } catch (err) {
      console.error(err);
      showError('Não foi possível registrar o atestado.');
    } finally {
      setSalvando(false);
    }
  };

  const remover = async (id: string) => {
    try {
      await removerAtestadoMedico(id);
      setLista((atual) => atual.filter((item) => item.id !== id));
      showSuccess('Atestado removido. A falta justificada deixa de ser travada.');
    } catch (err) {
      console.error(err);
      showError('Não foi possível remover o atestado.');
    }
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="Atestado médico"
      description={aluno.nome}
      icon={<FileText size={18} />}
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className="dd-btn-secondary">
            Fechar
          </button>
          <button type="button" onClick={salvar} disabled={salvando} className="dd-btn-primary">
            {salvando ? 'Registrando...' : 'Registrar atestado'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-xs sm:text-sm text-[var(--dd-ink-secondary)] leading-relaxed">
          O atestado justifica a falta e prevalece sobre a chamada do professor. Ele não abona a frequência.
        </p>

        {falhaCarga && (
          <AlertBanner tone="warning" role="status">
            Os atestados ainda não puderam ser carregados. Feche esta janela e aplique a atualização do banco antes de registrar.
          </AlertBanner>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
            Início
            <input
              type="date"
              value={inicio}
              onChange={(event) => setInicio(event.target.value)}
              className="dd-input mt-1.5 dd-tabular"
            />
          </label>
          <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
            Fim
            <input
              type="date"
              value={fim}
              onChange={(event) => setFim(event.target.value)}
              className="dd-input mt-1.5 dd-tabular"
            />
          </label>
        </div>

        <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
          Observação
          <input
            value={observacao}
            onChange={(event) => setObservacao(event.target.value)}
            className="dd-input mt-1.5"
            placeholder="Opcional"
          />
        </label>

        {lista.length > 0 && (
          <ul className="space-y-2 pt-2 border-t border-[var(--dd-border)]">
            {lista.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-sm"
              >
                <span className="font-semibold text-[var(--dd-status-partial)] dd-tabular">
                  {formatarDia(item.data_inicio)} a {formatarDia(item.data_fim)}
                </span>
                <button
                  type="button"
                  onClick={() => remover(item.id)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--dd-status-pending)] hover:underline"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remover
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
