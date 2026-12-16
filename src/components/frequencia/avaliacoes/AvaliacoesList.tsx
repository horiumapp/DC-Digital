import React from 'react';
import { Eye, Pencil, Trash2, List, Check, Calendar as CalendarIcon, Plus, Clock } from 'lucide-react';
import { Avaliacao, Aluno } from '../../../contexts/TurmaContext';
import { formatarDataParaISO, formatarDataParaExibicao, getBimestreNumero, getPeriodoInfoPorData } from '../../../utils/dateUtils';
import { isAvaliacaoPendente, parentIdVinculado } from '../../../utils/avaliacaoUtils';
import { EmptyPanel, StatusBadge } from '../../ui/UIPrimitives';

interface AvaliacoesListProps {
  avaliacoes: Avaliacao[];
  todasAvaliacoes?: Avaliacao[];
  currentBimestre?: string;
  onSelectBimestre?: (bimestre: string) => void;
  alunos: Aluno[];
  faltasPorData: Record<string, Set<string>>;
  onViewDetails: (av: Avaliacao) => void;
  onEdit: (av: Avaliacao) => void;
  onDelete: (av: Avaliacao) => void;
  onAddRP: (av: Avaliacao) => void;
  onShowGrades: (av: Avaliacao) => void;
  onSecondCall: (av: Avaliacao) => void;
  onAddAvaliacao: () => void;
  disabled?: boolean;
}

const AvaliacoesList = React.memo(function AvaliacoesList({
  avaliacoes,
  todasAvaliacoes: _todasAvaliacoes,
  currentBimestre = '1º Bimestre',
  onSelectBimestre: _onSelectBimestre,
  alunos,
  faltasPorData,
  onViewDetails,
  onEdit,
  onDelete,
  onAddRP,
  onShowGrades,
  onSecondCall,
  onAddAvaliacao,
  disabled,
}: AvaliacoesListProps) {
  const avsBim = React.useMemo(() => {
    const isRec = currentBimestre.toUpperCase().includes('RECUPERA');
    const targetNum = getBimestreNumero(currentBimestre);
    return avaliacoes.filter((av) => {
      if (parentIdVinculado(av.parent_id)) return false;
      const avRec =
        (av.bimestre || '').toUpperCase().includes('RECUPERA') ||
        getPeriodoInfoPorData(av.data)?.id === 'RECUPERAÇÃO';
      if (isRec) return avRec;
      if (avRec) return false;
      const avNum = getBimestreNumero(av.bimestre || '') ?? getBimestreNumero(av.data);
      return avNum === targetNum;
    });
  }, [avaliacoes, currentBimestre]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--dd-border)]">
        <div className="flex items-center gap-2">
          <StatusBadge tone="primary">
            <span>{currentBimestre}</span>
            <span className="dd-tabular font-bold">· {avsBim.length}</span>
          </StatusBadge>
        </div>

        {!disabled && (
          <button type="button" onClick={onAddAvaliacao} className="dd-btn-primary !min-h-9 !text-xs">
            <Plus className="w-4 h-4" /> Adicionar Avaliação
          </button>
        )}
      </div>

      {avsBim.length === 0 ? (
        <EmptyPanel
          icon={<CalendarIcon className="w-6 h-6" />}
          title={`Nenhuma avaliação cadastrada no ${currentBimestre}`}
          description="Não há avaliações cadastradas para esta turma neste bimestre."
          action={
            !disabled ? (
              <button type="button" onClick={onAddAvaliacao} className="dd-btn-primary !text-xs">
                <Plus className="w-4 h-4" /> Cadastrar Avaliação
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Visualização Mobile (Cards) */}
          <div className="block md:hidden space-y-3">
            {avsBim.map((av) => {
              const temPendencia = isAvaliacaoPendente(av, avaliacoes, alunos, faltasPorData);
              const hasAbsences = (faltasPorData[formatarDataParaISO(av.data)] || new Set()).size > 0;
              const alreadyHasSecondCall = avaliacoes.some(
                (rp) => String(rp.parent_id) === String(av.id) && rp.tipo.includes('2CH'),
              );
              const canAddRP =
                alunos.some((aluno) => {
                  const notaStr = aluno.notas?.[av.id] || aluno.notas?.[String(av.id)];
                  const nota = parseFloat((notaStr || '').replace(',', '.'));
                  const maxVal = av.valorMaximo ? Number(av.valorMaximo) : 10;
                  return !isNaN(nota) && nota < maxVal / 2;
                }) && !avaliacoes.some((rp) => String(rp.parent_id) === String(av.id));

              const rps = avaliacoes.filter((rp) => String(rp.parent_id) === String(av.id));

              return (
                <div key={av.id} className="dd-card p-4 space-y-3.5">
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--dd-border)] pb-3">
                    <div className="flex items-center gap-2.5">
                      <StatusBadge tone={temPendencia ? 'warning' : 'success'}>
                        {temPendencia ? <Clock className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
                        {temPendencia ? 'Pendente' : 'Lançada'}
                      </StatusBadge>
                      <span className="text-[var(--dd-ink)] font-bold text-base">{av.tipo}</span>
                    </div>
                    {av.valorMaximo && (
                      <StatusBadge tone="primary" className="dd-tabular">
                        {Number(av.valorMaximo).toFixed(2).replace('.', ',')} pts
                      </StatusBadge>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 text-[var(--dd-ink-secondary)] font-semibold dd-tabular">
                      <CalendarIcon className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
                      <span>{formatarDataParaExibicao(av.data)}</span>
                    </div>
                    <StatusBadge tone="neutral">{av.instrumento}</StatusBadge>
                  </div>

                  {rps.length > 0 && (
                    <div className="space-y-2 pt-1">
                      {rps.map((rp) => {
                        const is2CH = rp.tipo?.includes('2CH');
                        return (
                          <div
                            key={rp.id}
                            className={`rounded-xl border p-3 space-y-2.5 ${
                              is2CH
                                ? 'bg-sky-500/8 border-sky-500/25'
                                : 'bg-amber-500/8 border-amber-500/25'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`w-5 h-5 rounded-md flex items-center justify-center font-bold text-xs ${
                                    is2CH
                                      ? 'bg-sky-500/20 text-[var(--dd-status-info)]'
                                      : 'bg-amber-500/20 text-[var(--dd-status-partial)]'
                                  }`}
                                >
                                  {is2CH ? '2' : '+'}
                                </span>
                                <span className="text-[var(--dd-ink)] font-bold text-sm">
                                  {is2CH
                                    ? rp.tipo === '2CH'
                                      ? `2ª CH (${av.tipo})`
                                      : rp.tipo.replace('Chamada', 'CH')
                                    : rp.tipo}
                                </span>
                              </div>
                              <span className="text-xs font-semibold text-[var(--dd-ink-muted)] dd-tabular">
                                {formatarDataParaExibicao(rp.data)}
                              </span>
                            </div>

                            <StatusBadge tone="neutral">{rp.instrumento}</StatusBadge>

                            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[var(--dd-border)]">
                              <button
                                type="button"
                                onClick={() => onShowGrades(rp)}
                                className="dd-btn-secondary !min-h-8 !text-xs"
                              >
                                <List className="w-3.5 h-3.5" /> Notas
                              </button>
                              {!disabled && (
                                <button
                                  type="button"
                                  onClick={() => onEdit(rp)}
                                  className="dd-btn-secondary !min-h-8 !text-xs"
                                >
                                  <Pencil className="w-3.5 h-3.5" /> Alterar
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onViewDetails(rp)}
                                className="dd-btn-secondary !min-h-8 !text-xs"
                              >
                                <Eye className="w-3.5 h-3.5" /> Detalhes
                              </button>
                              {!disabled && (
                                <button
                                  type="button"
                                  onClick={() => onDelete(rp)}
                                  className="dd-btn-danger !min-h-8 !text-xs"
                                >
                                  <Trash2 className="w-3.5 h-3.5" /> Remover
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="space-y-2 pt-2 border-t border-[var(--dd-border)]">
                    <div className={`grid ${disabled ? 'grid-cols-2' : 'grid-cols-3'} gap-2`}>
                      <button
                        type="button"
                        onClick={() => onShowGrades(av)}
                        className="dd-btn-primary !min-h-9 !text-xs"
                      >
                        <List className="w-3.5 h-3.5" /> Notas
                      </button>

                      {!disabled && (
                        <button
                          type="button"
                          onClick={() => onEdit(av)}
                          className="dd-btn-secondary !min-h-9 !text-xs"
                        >
                          <Pencil className="w-3.5 h-3.5" /> Alterar
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onViewDetails(av)}
                        className="dd-btn-secondary !min-h-9 !text-xs"
                      >
                        <Eye className="w-3.5 h-3.5" /> Detalhes
                      </button>
                    </div>

                    {!disabled && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {canAddRP && (
                          <button
                            type="button"
                            onClick={() => onAddRP(av)}
                            className="dd-btn-secondary flex-1 min-w-[120px] !min-h-9 !text-xs"
                          >
                            <Plus className="w-3.5 h-3.5" /> Adicionar RP
                          </button>
                        )}

                        {hasAbsences && !alreadyHasSecondCall && (
                          <button
                            type="button"
                            onClick={() => onSecondCall(av)}
                            className="dd-btn-secondary flex-1 min-w-[120px] !min-h-9 !text-xs"
                          >
                            2ª chamada
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => onDelete(av)}
                          className="dd-btn-danger !min-h-9 !text-xs"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Remover
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Visualização Desktop (Tabela) */}
          <div className="hidden md:block dd-table-wrap">
            <table className="dd-table">
              <thead>
                <tr>
                  <th>Tipo</th>
                  <th>Data</th>
                  <th>Instrumento</th>
                  <th className="text-center">Ações</th>
                </tr>
              </thead>
              <tbody>
                <tr className="bg-[var(--dd-primary-soft)]">
                  <td colSpan={4} className="font-semibold text-[var(--dd-primary)] text-xs">
                    {currentBimestre} ({avsBim.length} {avsBim.length === 1 ? 'avaliação' : 'avaliações'})
                  </td>
                </tr>
                {avsBim.map((av) => {
                  const temPendencia = isAvaliacaoPendente(av, avaliacoes, alunos, faltasPorData);
                  const rps = avaliacoes.filter((rp) => String(rp.parent_id) === String(av.id));
                  const hasAbsences = (faltasPorData[formatarDataParaISO(av.data)] || new Set()).size > 0;
                  const alreadyHasSecondCall = avaliacoes.some(
                    (rp) => String(rp.parent_id) === String(av.id) && rp.tipo.includes('2CH'),
                  );
                  const canAddRP =
                    alunos.some((aluno) => {
                      const notaStr = aluno.notas?.[av.id] || aluno.notas?.[String(av.id)];
                      const nota = parseFloat((notaStr || '').replace(',', '.'));
                      const maxVal = av.valorMaximo ? Number(av.valorMaximo) : 10;
                      return !isNaN(nota) && nota < maxVal / 2;
                    }) && !avaliacoes.some((rp) => String(rp.parent_id) === String(av.id));

                  return (
                    <React.Fragment key={av.id}>
                      <tr>
                        <td>
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <span
                              className={`w-5 h-5 rounded-full flex items-center justify-center text-white shrink-0 ${
                                temPendencia ? 'bg-[var(--dd-accent-amber)]' : 'bg-[var(--dd-accent-emerald)]'
                              }`}
                              title={temPendencia ? 'Notas pendentes' : 'Notas lançadas'}
                            >
                              {temPendencia ? <Clock className="w-3 h-3" /> : <Check className="w-3 h-3" />}
                            </span>
                            <span className="text-[var(--dd-ink)] font-bold text-sm">{av.tipo}</span>
                          </div>
                        </td>
                        <td>
                          <div className="flex items-center gap-2 text-[var(--dd-ink-secondary)] font-medium text-xs dd-tabular">
                            <CalendarIcon className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
                            {formatarDataParaExibicao(av.data)}
                          </div>
                        </td>
                        <td>
                          <StatusBadge tone="neutral">{av.instrumento}</StatusBadge>
                        </td>
                        <td>
                          <div className="flex items-center justify-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => onViewDetails(av)}
                              className="dd-btn-secondary !min-h-8 !px-2.5 !text-xs"
                            >
                              <Eye className="w-3.5 h-3.5" /> Detalhes
                            </button>

                            {!disabled && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onEdit(av)}
                                  className="dd-btn-secondary !min-h-8 !px-2.5 !text-xs"
                                >
                                  <Pencil className="w-3.5 h-3.5" /> Alterar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDelete(av)}
                                  className="dd-btn-danger !min-h-8 !px-2.5 !text-xs"
                                >
                                  <Trash2 className="w-3.5 h-3.5" /> Remover
                                </button>
                                {canAddRP && (
                                  <button
                                    type="button"
                                    onClick={() => onAddRP(av)}
                                    className="dd-btn-secondary !min-h-8 !px-2.5 !text-xs"
                                  >
                                    <Plus className="w-3.5 h-3.5 text-[var(--dd-primary)]" /> Adicionar RP
                                  </button>
                                )}
                              </>
                            )}

                            <button
                              type="button"
                              onClick={() => onShowGrades(av)}
                              className="dd-btn-primary !min-h-8 !px-2.5 !text-xs"
                            >
                              <List className="w-3.5 h-3.5" /> Notas
                            </button>

                            {!disabled && hasAbsences && !alreadyHasSecondCall && (
                              <button
                                type="button"
                                onClick={() => onSecondCall(av)}
                                className="dd-btn-secondary !min-h-8 !px-2.5 !text-xs"
                              >
                                2ª chamada
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {rps.map((rp) => {
                        const is2CH = rp.tipo?.includes('2CH');
                        return (
                          <tr
                            key={rp.id}
                            className={is2CH ? 'bg-sky-500/5' : 'bg-amber-500/5'}
                          >
                            <td>
                              <div className="flex items-center gap-2.5 pl-3">
                                <span
                                  className={`w-5 h-5 rounded-md flex items-center justify-center font-bold text-xs ${
                                    is2CH
                                      ? 'bg-sky-500/20 text-[var(--dd-status-info)]'
                                      : 'bg-amber-500/20 text-[var(--dd-status-partial)]'
                                  }`}
                                >
                                  {is2CH ? '2' : '+'}
                                </span>
                                <span className="text-[var(--dd-ink)] font-semibold text-sm">
                                  {is2CH
                                    ? rp.tipo === '2CH'
                                      ? `2ª CH (${av.tipo})`
                                      : rp.tipo.replace('Chamada', 'CH')
                                    : rp.tipo}
                                </span>
                              </div>
                            </td>
                            <td>
                              <div className="flex items-center gap-2 text-[var(--dd-ink-secondary)] font-medium text-xs dd-tabular">
                                <CalendarIcon className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
                                {formatarDataParaExibicao(rp.data)}
                              </div>
                            </td>
                            <td>
                              <StatusBadge tone="neutral">{rp.instrumento}</StatusBadge>
                            </td>
                            <td>
                              <div className="flex items-center justify-center gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => onViewDetails(rp)}
                                  className="dd-btn-secondary !min-h-8 !px-2.5 !text-xs"
                                >
                                  <Eye className="w-3.5 h-3.5" /> Detalhes
                                </button>
                                {!disabled && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => onEdit(rp)}
                                      className="dd-btn-secondary !min-h-8 !px-2.5 !text-xs"
                                    >
                                      <Pencil className="w-3.5 h-3.5" /> Alterar
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onDelete(rp)}
                                      className="dd-btn-danger !min-h-8 !px-2.5 !text-xs"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" /> Remover
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onShowGrades(rp)}
                                  className="dd-btn-primary !min-h-8 !px-2.5 !text-xs"
                                >
                                  <List className="w-3.5 h-3.5" /> Notas
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
});

export default AvaliacoesList;
