import React, { useEffect, useState } from 'react';
import { HeartHandshake, Plus } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useToast } from '../../components/common/Toast';
import { EmptyPanel, Skeleton, StatusBadge } from '../../components/ui/UIPrimitives';
import {
  encerrarAtendimentoEducacional,
  listarAtendimentosEducacionais,
  salvarAtendimentoEducacional,
  type AtendimentoEducacional,
  type TipoAtendimentoEducacional,
} from '../../services/atendimentosEducacionaisService';

interface EscolaOption {
  id: string;
  nome: string;
  rede_id?: string | null;
}

interface AlunoOption {
  id: string;
  nome: string;
  escola_id: string;
}

interface SubTabAtendimentosAeeProps {
  redeId: string;
}

export default function SubTabAtendimentosAee({ redeId }: SubTabAtendimentosAeeProps) {
  const { showError, showSuccess } = useToast();
  const [escolas, setEscolas] = useState<EscolaOption[]>([]);
  const [alunos, setAlunos] = useState<AlunoOption[]>([]);
  const [atendimentos, setAtendimentos] = useState<AtendimentoEducacional[]>([]);
  const [escolaId, setEscolaId] = useState('');
  const [escolaSrmId, setEscolaSrmId] = useState('');
  const [alunoId, setAlunoId] = useState('');
  const [tipo, setTipo] = useState<TipoAtendimentoEducacional>('AEE');
  const [salaRecursos, setSalaRecursos] = useState('');
  const [profissionalNome, setProfissionalNome] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function carregarEscolas() {
      setLoading(true);
      let query = supabase
        .from('escolas')
        .select('id, nome, rede_id')
        .eq('status', 'Ativa')
        .order('nome');
      if (redeId) query = query.eq('rede_id', redeId);
      const { data } = await query;
      if (!cancelled) {
        const list = (data ?? []) as EscolaOption[];
        setEscolas(list);
        const firstId = list[0]?.id || '';
        setEscolaId((prev) => (list.some((e) => e.id === prev) ? prev : firstId));
        setEscolaSrmId((prev) => (list.some((e) => e.id === prev) ? prev : firstId));
        setLoading(false);
      }
    }
    void carregarEscolas();
    return () => {
      cancelled = true;
    };
  }, [redeId]);

  useEffect(() => {
    let cancelled = false;
    async function carregarPorEscola() {
      if (!escolaId) {
        setAlunos([]);
        setAtendimentos([]);
        return;
      }
      const [alunosRes, aeeList] = await Promise.all([
        supabase
          .from('alunos')
          .select('id, nome, escola_id')
          .eq('escola_id', escolaId)
          .order('nome')
          .limit(200),
        listarAtendimentosEducacionais({ escolaId }).catch(() => []),
      ]);
      if (!cancelled) {
        const aList = (alunosRes.data ?? []) as AlunoOption[];
        setAlunos(aList);
        setAlunoId((prev) => (aList.some((a) => a.id === prev) ? prev : aList[0]?.id || ''));
        setAtendimentos(aeeList);
      }
    }
    void carregarPorEscola();
    return () => {
      cancelled = true;
    };
  }, [escolaId]);

  const handleAdicionar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!alunoId || !escolaId || !escolaSrmId) return;
    setSaving(true);
    try {
      const escola = escolas.find((x) => x.id === escolaId);
      const novo = await salvarAtendimentoEducacional({
        rede_id: escola?.rede_id ?? (redeId || null),
        aluno_id: alunoId,
        escola_id: escolaId,
        escola_atendimento_id: escolaSrmId,
        tipo_atendimento: tipo,
        sala_recursos: salaRecursos || null,
        profissional_responsavel_nome: profissionalNome || null,
        ativo: true,
      });
      setAtendimentos((prev) => [novo, ...prev]);
      setSalaRecursos('');
      setProfissionalNome('');
      showSuccess('Atendimento educacional especializado registrado.');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Não foi possível registrar o atendimento.');
    } finally {
      setSaving(false);
    }
  };

  const handleEncerrar = async (id: string) => {
    try {
      const updated = await encerrarAtendimentoEducacional(id);
      setAtendimentos((prev) => prev.map((a) => (a.id === id ? updated : a)));
      showSuccess('Atendimento encerrado.');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Não foi possível encerrar o atendimento.');
    }
  };

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-28 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <form onSubmit={handleAdicionar} className="dd-card space-y-4 p-4">
        <h4 className="text-sm font-semibold text-[var(--dd-ink)]">
          Registrar Atendimento Educacional Especializado (AEE)
        </h4>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-1">
            <label htmlFor="aee-escola" className="text-xs font-medium text-[var(--dd-ink-muted)]">Escola de matrícula</label>
            <select id="aee-escola" value={escolaId} onChange={(e) => setEscolaId(e.target.value)} className="dd-select h-9 text-sm">
              {escolas.map((esc) => (
                <option key={esc.id} value={esc.id}>{esc.nome}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="aee-aluno" className="text-xs font-medium text-[var(--dd-ink-muted)]">Estudante</label>
            <select id="aee-aluno" value={alunoId} onChange={(e) => setAlunoId(e.target.value)} className="dd-select h-9 text-sm">
              {alunos.length === 0 ? (
                <option value="">Nenhum estudante</option>
              ) : (
                alunos.map((a) => (
                  <option key={a.id} value={a.id}>{a.nome}</option>
                ))
              )}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="aee-srm" className="text-xs font-medium text-[var(--dd-ink-muted)]">Escola de atendimento (SRM)</label>
            <select id="aee-srm" value={escolaSrmId} onChange={(e) => setEscolaSrmId(e.target.value)} className="dd-select h-9 text-sm">
              {escolas.map((esc) => (
                <option key={esc.id} value={esc.id}>{esc.nome}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="aee-tipo" className="text-xs font-medium text-[var(--dd-ink-muted)]">Tipo</label>
            <select id="aee-tipo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoAtendimentoEducacional)} className="dd-select h-9 text-sm">
              <option value="AEE">AEE</option>
              <option value="SRM">Sala de Recursos Multifuncionais</option>
              <option value="ACOMPANHAMENTO_ESPECIALIZADO">Acompanhamento Especializado</option>
              <option value="OUTRO">Outro</option>
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-1 flex-wrap gap-3">
            <input
              type="text"
              placeholder="Sala de recursos (ex: SRM 01)"
              value={salaRecursos}
              onChange={(e) => setSalaRecursos(e.target.value)}
              className="dd-input h-9 w-full text-sm sm:w-56"
            />
            <input
              type="text"
              placeholder="Profissional responsável"
              value={profissionalNome}
              onChange={(e) => setProfissionalNome(e.target.value)}
              className="dd-input h-9 w-full text-sm sm:w-64"
            />
          </div>
          <button type="submit" disabled={saving || !alunoId} className="dd-btn-primary h-9 gap-2 px-4 text-xs">
            <Plus className="h-3.5 w-3.5" />
            {saving ? 'Salvando...' : 'Registrar AEE'}
          </button>
        </div>
      </form>

      {atendimentos.length === 0 ? (
        <EmptyPanel
          icon={<HeartHandshake className="h-5 w-5" />}
          title="Nenhum atendimento AEE registrado"
          description="Os atendimentos preservam a matrícula regular e sincronizam o indicador aee_ativo automaticamente."
        />
      ) : (
        <div className="dd-card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--dd-border)] bg-[var(--dd-surface-alt)] text-xs text-[var(--dd-ink-muted)]">
              <tr>
                <th className="px-4 py-3 font-semibold">Tipo</th>
                <th className="px-4 py-3 font-semibold">Sala</th>
                <th className="px-4 py-3 font-semibold">Profissional</th>
                <th className="px-4 py-3 font-semibold">Início</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dd-border)]">
              {atendimentos.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 font-medium text-[var(--dd-ink)]">{item.tipo_atendimento}</td>
                  <td className="px-4 py-3 text-[var(--dd-ink-muted)]">{item.sala_recursos || '—'}</td>
                  <td className="px-4 py-3 text-[var(--dd-ink-muted)]">{item.profissional_responsavel_nome || '—'}</td>
                  <td className="px-4 py-3 text-xs dd-tabular text-[var(--dd-ink-muted)]">{item.data_inicio}</td>
                  <td className="px-4 py-3">
                    <StatusBadge tone={item.ativo ? 'success' : 'neutral'}>
                      {item.ativo ? 'Ativo' : 'Encerrado'}
                    </StatusBadge>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {item.ativo && (
                      <button
                        type="button"
                        onClick={() => void handleEncerrar(item.id)}
                        className="dd-btn-secondary h-7 px-2.5 text-xs"
                      >
                        Encerrar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
