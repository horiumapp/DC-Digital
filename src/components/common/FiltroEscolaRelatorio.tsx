import { Building2, ChevronDown } from 'lucide-react';

interface FiltroEscolaRelatorioProps {
  escolas: Array<{ id: string; nome: string }>;
  value: string;
  onChange: (escolaId: string) => void;
  disabled?: boolean;
  className?: string;
  id?: string;
}

export default function FiltroEscolaRelatorio({
  escolas,
  value,
  onChange,
  disabled = false,
  className = '',
  id = 'filtro-escola-relatorio',
}: FiltroEscolaRelatorioProps) {
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-[var(--dd-ink-muted)]">
        Escola
      </label>
      <div className="relative">
        <Building2
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]"
          aria-hidden="true"
        />
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className="dd-select appearance-none h-10 pl-9 pr-9 text-sm font-medium"
        >
          <option value="">Todas as escolas</option>
          {escolas.map((esc) => (
            <option key={esc.id} value={esc.id}>
              {esc.nome}
            </option>
          ))}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]"
          aria-hidden="true"
        />
      </div>
    </div>
  );
}
