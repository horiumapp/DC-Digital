import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { APP_CONFIG } from '../../config/appConfig';
import { useToast } from '../../components/common/Toast';
import {
  carregarFeriados,
  incluirFeriadosNacionais,
  removerFeriado,
  salvarFeriado,
  type Feriado,
} from '../../services/feriados';

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function iso(ano: number, mes: number, dia: number) {
  return `${ano}-${String(mes + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

export default function TabFeriados() {
  const { showSuccess, showError } = useToast();
  const [ano, setAno] = useState(APP_CONFIG.YEAR);
  const [mes, setMes] = useState(new Date().getMonth());
  const [lista, setLista] = useState<Feriado[]>([]);
  const [loading, setLoading] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [diaSelecionado, setDiaSelecionado] = useState<string | null>(null);
  const [nome, setNome] = useState('');

  const carregar = useCallback(async (anoLetivo: number) => {
    setLoading(true);
    try {
      setLista(await carregarFeriados(anoLetivo));
    } catch {
      showError('Não foi possível carregar os feriados da rede.');
    } finally {
      setLoading(false);
    }
  }, [showError]);

  useEffect(() => {
    carregar(ano);
  }, [ano, carregar]);

  const porData = useMemo(() => new Map(lista.map(item => [item.data, item.nome])), [lista]);

  const dias = useMemo(() => {
    const primeiro = new Date(ano, mes, 1).getDay();
    const total = new Date(ano, mes + 1, 0).getDate();
    const celulas: Array<number | null> = Array.from({ length: primeiro }, () => null);
    for (let dia = 1; dia <= total; dia += 1) celulas.push(dia);
    return celulas;
  }, [ano, mes]);

  const escolherDia = (dia: number) => {
    const data = iso(ano, mes, dia);
    setDiaSelecionado(data);
    setNome(porData.get(data) || '');
  };

  const gravar = async () => {
    if (!diaSelecionado) return;
    setSalvando(true);
    try {
      await salvarFeriado(diaSelecionado, nome);
      setLista(await carregarFeriados(ano));
      showSuccess('Feriado salvo para toda a rede.');
    } catch {
      showError('Não foi possível salvar o feriado. Confira se o seu acesso é de administrador ou SEMEC.');
    } finally {
      setSalvando(false);
    }
  };

  const apagar = async () => {
    if (!diaSelecionado) return;
    setSalvando(true);
    try {
      await removerFeriado(diaSelecionado);
      setLista(await carregarFeriados(ano));
      setNome('');
      showSuccess('Feriado removido. O dia volta a contar como aula quando estiver no horário.');
    } catch {
      showError('Não foi possível remover o feriado.');
    } finally {
      setSalvando(false);
    }
  };

  const incluirNacionais = async () => {
    setSalvando(true);
    try {
      const incluidos = await incluirFeriadosNacionais(ano);
      setLista(await carregarFeriados(ano));
      showSuccess(incluidos > 0 ? `${incluidos} feriados nacionais incluídos. Confira o mês e ajuste o que for municipal.` : 'Os feriados nacionais deste ano já estavam no calendário.');
    } catch {
      showError('Não foi possível incluir os feriados nacionais.');
    } finally {
      setSalvando(false);
    }
  };

  const doMes = lista.filter(item => item.data.startsWith(`${ano}-${String(mes + 1).padStart(2, '0')}`));

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 border-b border-[var(--dd-border)] pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h3 className="text-base font-semibold text-[var(--dd-ink)]">Feriados da rede</h3>
          <p className="mt-0.5 text-xs text-[var(--dd-ink-muted)]">
            Um dia marcado aqui não tem aula em nenhuma escola. O lançamento já gravado permanece.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="dd-btn-secondary h-9 w-9 p-0"
            aria-label="Ano anterior"
            onClick={() => setAno(valor => valor - 1)}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-16 text-center text-sm font-bold dd-tabular text-[var(--dd-ink)]">{ano}</span>
          <button
            type="button"
            className="dd-btn-secondary h-9 w-9 p-0"
            aria-label="Próximo ano"
            onClick={() => setAno(valor => valor + 1)}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={incluirNacionais}
        disabled={salvando}
        className="dd-btn-secondary h-9 px-4 text-xs"
      >
        Incluir feriados nacionais de {ano}
      </button>

      <div className="flex items-center justify-between rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-3 py-2">
        <button
          type="button"
          className="dd-btn-secondary h-8 w-8 p-0"
          aria-label="Mês anterior"
          onClick={() => setMes(valor => valor === 0 ? 11 : valor - 1)}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <h4 className="text-sm font-semibold text-[var(--dd-ink)]">{MESES[mes]}</h4>
        <button
          type="button"
          className="dd-btn-secondary h-8 w-8 p-0"
          aria-label="Próximo mês"
          onClick={() => setMes(valor => valor === 11 ? 0 : valor + 1)}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {loading ? (
        <p className="text-sm text-[var(--dd-ink-muted)]">Carregando os feriados…</p>
      ) : (
        <div className="grid grid-cols-7 gap-1.5">
          {SEMANA.map(dia => (
            <div key={dia} className="py-1 text-center text-xs font-semibold text-[var(--dd-ink-subtle)]">{dia}</div>
          ))}
          {dias.map((dia, indice) => {
            if (!dia) return <div key={`vazio-${indice}`} />;
            const data = iso(ano, mes, dia);
            const marcado = porData.get(data);
            const ativo = diaSelecionado === data;
            return (
              <button
                key={data}
                type="button"
                onClick={() => escolherDia(dia)}
                className={`min-h-14 rounded-xl border px-2 py-1.5 text-left transition-colors ${
                  marcado
                    ? 'border-[var(--dd-warning)] bg-[var(--dd-warning-soft)]'
                    : 'border-[var(--dd-border)] bg-[var(--dd-surface)] hover:bg-[var(--dd-surface-alt)]'
                } ${ativo ? 'ring-2 ring-[var(--dd-primary)]' : ''}`}
                aria-label={marcado ? `${dia} de ${MESES[mes]}, feriado ${marcado}` : `${dia} de ${MESES[mes]}`}
              >
                <span className="block text-sm font-semibold dd-tabular text-[var(--dd-ink)]">{dia}</span>
                {marcado && (
                  <span className="mt-0.5 line-clamp-2 block text-[11px] leading-tight font-medium text-[var(--dd-warning)]">
                    {marcado}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {diaSelecionado && (
        <div className="dd-card space-y-3 p-4">
          <p className="text-sm font-semibold dd-tabular text-[var(--dd-ink)]">
            Dia {diaSelecionado.split('-').reverse().join('/')}
          </p>
          <label className="block text-xs font-medium text-[var(--dd-ink-muted)]" htmlFor="nome-feriado">
            Nome do feriado
          </label>
          <input
            id="nome-feriado"
            value={nome}
            maxLength={80}
            onChange={event => setNome(event.target.value)}
            placeholder="Ex.: Aniversário da cidade"
            className="dd-input h-10 text-sm"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={gravar}
              disabled={salvando || !nome.trim()}
              className="dd-btn-primary h-9 px-4 text-xs"
            >
              Salvar feriado
            </button>
            {porData.has(diaSelecionado) && (
              <button
                type="button"
                onClick={apagar}
                disabled={salvando}
                className="dd-btn-danger h-9 px-4 text-xs"
              >
                Remover
              </button>
            )}
          </div>
        </div>
      )}

      <div className="dd-card p-4">
        <h4 className="mb-2 text-sm font-semibold text-[var(--dd-ink)]">Neste mês</h4>
        {doMes.length === 0 ? (
          <p className="text-sm text-[var(--dd-ink-muted)]">Nenhum feriado em {MESES[mes]}.</p>
        ) : (
          <ul className="space-y-1.5">
            {doMes.map(item => (
              <li key={item.data} className="text-sm text-[var(--dd-ink-muted)]">
                <button
                  type="button"
                  className="font-semibold dd-tabular text-[var(--dd-primary)] hover:underline"
                  onClick={() => { setDiaSelecionado(item.data); setNome(item.nome); }}
                >
                  {item.data.split('-').reverse().join('/')}
                </button>
                {' — '}<span className="text-[var(--dd-ink)]">{item.nome}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
