import React, { useEffect, useMemo, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { getEscolaLogo, isNomeValido, LOGO_PADRAO_SEMED } from '../../utils/escolaUtils';
import { nomeArquivoRelatorioAluno, salvarElementoComoPdf } from '../../utils/printRelatorio';

export interface HorarioAlunoInfo {
  nome: string;
  matricula: string;
  numero_aluno: number;
  escola_nome: string;
  escola_inep: string;
  escola_endereco: string;
  escola_diretor: string;
  escola_secretario?: string;
  escola_logo_url?: string;
  turma_nome: string;
  turma_turno: string;
  turma_ano: string;
  ensino_modalidade: string;
}

interface SlotHorario {
  dia_semana: number;
  tempo_ordem: number;
  componente: string;
  professor_nome: string;
}

const DIAS = [
  { id: 1, label: 'Segunda-Feira' },
  { id: 2, label: 'Terça-Feira' },
  { id: 3, label: 'Quarta-Feira' },
  { id: 4, label: 'Quinta-Feira' },
  { id: 5, label: 'Sexta-Feira' },
  { id: 6, label: 'Sábado' },
];

const TONES = [
  'lilac-a', 'lilac-b', 'lilac-c', 'lilac-d', 'lilac-e', 'lilac-f', 'lilac-g', 'lilac-h',
];

function abrevComponente(nome: string): string {
  const base = String(nome || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (!base) return '—';
  const mapa: Record<string, string> = {
    'língua portuguesa': 'PORT',
    'português': 'PORT',
    'língua inglesa': 'ING',
    'inglês': 'ING',
    'educação física': 'EDFIS',
    'ensino religioso': 'ER',
    'matemática': 'MAT',
    'geografia': 'GEO',
    'história': 'HIST',
    'ciências': 'CIENC',
    'artes': 'ARTES',
  };
  const chave = base.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  for (const [origem, sigla] of Object.entries(mapa)) {
    const origemNorm = origem.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (chave === origemNorm || chave.includes(origemNorm)) return sigla;
  }
  const partes = base.split(/\s+/).filter(Boolean);
  if (partes.length === 1) return base.slice(0, 5).toUpperCase();
  return partes.map(p => p[0]).join('').slice(0, 5).toUpperCase();
}

function faseTurma(turmaNome: string): string {
  const parts = String(turmaNome || '').trim().split(/\s+/);
  if (parts.length > 1 && parts[parts.length - 1].length === 1) {
    return parts.slice(0, -1).join(' ').toUpperCase();
  }
  return String(turmaNome || '').toUpperCase() || '—';
}

function letraTurma(turmaNome: string): string {
  const parts = String(turmaNome || '').trim().split(/\s+/);
  const last = parts[parts.length - 1];
  return last && last.length === 1 ? last.toUpperCase() : '—';
}

interface HorarioTabProps {
  aluno: HorarioAlunoInfo;
}

export default function HorarioTab({ aluno }: HorarioTabProps) {
  const [slots, setSlots] = useState<SlotHorario[]>([]);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState('');
  const [gerandoPdf, setGerandoPdf] = useState(false);

  useEffect(() => {
    let ativo = true;
    (async () => {
      setLoading(true);
      setErro('');
      const { data, error } = await supabase.rpc('get_horario_turma_aluno');
      if (!ativo) return;
      if (error) {
        setErro('Não foi possível carregar o horário da turma.');
        setSlots([]);
      } else {
        setSlots((data || []).map((item: SlotHorario) => ({
          dia_semana: Number(item.dia_semana),
          tempo_ordem: Number(item.tempo_ordem),
          componente: String(item.componente || '').trim(),
          professor_nome: String(item.professor_nome || '').trim(),
        })));
      }
      setLoading(false);
    })();
    return () => { ativo = false; };
  }, []);

  const tempos = useMemo(() => {
    const set = new Set(slots.map(s => s.tempo_ordem).filter(n => n > 0));
    const lista = [...set].sort((a, b) => a - b);
    return lista.length > 0 ? lista : [1, 2, 3, 4, 5];
  }, [slots]);

  const componentes = useMemo(
    () => [...new Set(slots.map(s => s.componente).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [slots],
  );

  const toneByComponente = useMemo(() => {
    const map = new Map<string, string>();
    componentes.forEach((nome, index) => map.set(nome, TONES[index % TONES.length]));
    return map;
  }, [componentes]);

  const grade = useMemo(() => {
    const map = new Map<string, SlotHorario>();
    slots.forEach(slot => {
      map.set(`${slot.dia_semana}-${slot.tempo_ordem}`, slot);
    });
    return map;
  }, [slots]);

  const logoEscola = getEscolaLogo({
    logo_url: aluno.escola_logo_url,
    nome: aluno.escola_nome,
  });
  const diretorExibicao = isNomeValido(aluno.escola_diretor) ? aluno.escola_diretor.trim() : '';
  const secretarioExibicao = isNomeValido(aluno.escola_secretario) ? (aluno.escola_secretario || '').trim() : '';
  const emitidoEm = new Date();
  const dataEmissao = emitidoEm.toLocaleDateString('pt-BR');
  const horaEmissao = emitidoEm.toLocaleTimeString('pt-BR');

  const baixarPdf = async () => {
    if (gerandoPdf) return;
    setGerandoPdf(true);
    try {
      await salvarElementoComoPdf(
        'aluno-horario-print',
        nomeArquivoRelatorioAluno('Horario', aluno.nome),
      );
    } finally {
      setGerandoPdf(false);
    }
  };

  if (loading) {
    return (
      <div className="aluno-horario-loading">
        <Loader2 className="w-7 h-7 animate-spin text-[var(--dd-primary)]" />
        <p>Carregando horário…</p>
      </div>
    );
  }

  const gradeTabela = (
    <table className="aluno-horario-grid">
      <thead>
        <tr>
          <th>Tempos</th>
          {DIAS.map(dia => <th key={dia.id}>{dia.label}</th>)}
        </tr>
      </thead>
      <tbody>
        {tempos.map(tempo => (
          <tr key={tempo}>
            <th scope="row">
              <strong>{tempo}º TEMPO</strong>
            </th>
            {DIAS.map(dia => {
              const slot = grade.get(`${dia.id}-${tempo}`);
              const componente = slot?.componente || '';
              const tone = componente ? toneByComponente.get(componente) : '';
              return (
                <td key={`${dia.id}-${tempo}`}>
                  {componente ? (
                    <span className={`aluno-horario-chip tone-${tone}`} title={componente}>
                      <b>{abrevComponente(componente)}</b>
                      {slot?.professor_nome ? <small>{slot.professor_nome}</small> : null}
                    </span>
                  ) : (
                    <span className="aluno-horario-empty">—</span>
                  )}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <div className="aluno-horario">
      <div className="aluno-horario-toolbar no-print">
        <div>
          <span className="block text-xs font-medium text-[var(--dd-ink-subtle)]">Grade da turma</span>
          <h2>Horário escolar</h2>
        </div>
        <button type="button" className="portal-button" onClick={() => void baixarPdf()} disabled={gerandoPdf}>
          {gerandoPdf ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
          {gerandoPdf ? 'Gerando…' : 'Baixar em PDF'}
        </button>
      </div>

      {erro && <p className="aluno-horario-erro no-print">{erro}</p>}

      {/* Visão interativa na tela */}
      <div className="aluno-horario-sheet no-print">
        <header className="aluno-horario-meta">
          <div><span>Matrícula</span><strong>{aluno.matricula || '—'}</strong></div>
          <div><span>Nome</span><strong>{aluno.nome}</strong></div>
          <div><span>Ano</span><strong>{aluno.turma_ano}</strong></div>
          <div><span>Escola</span><strong>{aluno.escola_nome}</strong></div>
          <div><span>Ensino / Projeto</span><strong>{aluno.ensino_modalidade}</strong></div>
          <div><span>Fase</span><strong>{faseTurma(aluno.turma_nome)}</strong></div>
          <div><span>Turma</span><strong>{letraTurma(aluno.turma_nome)}</strong></div>
          <div><span>Turno</span><strong>{aluno.turma_turno || '—'}</strong></div>
        </header>
        <div className="aluno-horario-scroll">{gradeTabela}</div>
        {componentes.length > 0 && (
          <ul className="aluno-horario-legend" aria-label="Legenda das disciplinas">
            {componentes.map(nome => (
              <li key={nome}>
                <i className={`tone-${toneByComponente.get(nome)}`} />
                <span>{abrevComponente(nome)}</span>
                <small>{nome}</small>
              </li>
            ))}
          </ul>
        )}
        {!erro && slots.length === 0 && (
          <p className="aluno-horario-empty-state">Ainda não há horário cadastrado para esta turma.</p>
        )}
      </div>

      {/* Documento oficial para impressão/PDF */}
      <div id="aluno-horario-print" className="aluno-horario-doc">
        <div className="aluno-horario-doc-header">
          <div className="aluno-horario-doc-brand">
            <img
              src={logoEscola}
              alt={`Logo da ${aluno.escola_nome}`}
              onError={(e) => {
                if (!e.currentTarget.src.endsWith(LOGO_PADRAO_SEMED)) {
                  e.currentTarget.src = LOGO_PADRAO_SEMED;
                }
              }}
            />
            <h2>{aluno.escola_nome || 'Escola'}</h2>
          </div>
          <div className="aluno-horario-doc-divider" />
          <div className="aluno-horario-doc-escola">
            <p><strong>ESCOLA:</strong> {aluno.escola_nome}</p>
            <p><strong>ENDEREÇO:</strong> {aluno.escola_endereco || '—'}</p>
            <p><strong>INEP:</strong> {aluno.escola_inep || '—'}</p>
            <p><strong>DIRETOR(A):</strong> {diretorExibicao || '—'}</p>
            {secretarioExibicao && <p><strong>SECRETÁRIO(A):</strong> {secretarioExibicao}</p>}
            <p><strong>DATA EMISSÃO:</strong> {dataEmissao}</p>
          </div>
        </div>

        <div className="aluno-horario-doc-title">Horário Escolar</div>

        <div className="aluno-horario-doc-aluno">
          <div className="row">
            <div className="cell w-matricula">
              <span>Matrícula</span>
              <strong>{aluno.matricula || '—'}</strong>
            </div>
            <div className="cell w-numero">
              <span>Nº Aluno</span>
              <strong>{aluno.numero_aluno || '—'}</strong>
            </div>
            <div className="cell flex-1">
              <span>Nome do Aluno</span>
              <strong>{aluno.nome}</strong>
            </div>
            <div className="cell w-inep">
              <span>INEP Escola</span>
              <strong>{aluno.escola_inep || '—'}</strong>
            </div>
          </div>
          <div className="row">
            <div className="cell flex-1">
              <span>Ensino / Projeto</span>
              <strong>{aluno.ensino_modalidade}</strong>
            </div>
            <div className="cell w-ano">
              <span>Ano</span>
              <strong>{aluno.turma_ano}</strong>
            </div>
            <div className="cell w-fase">
              <span>Fase</span>
              <strong>{faseTurma(aluno.turma_nome)}</strong>
            </div>
            <div className="cell w-turma">
              <span>Turma</span>
              <strong>{letraTurma(aluno.turma_nome)}</strong>
            </div>
            <div className="cell w-turno">
              <span>Turno</span>
              <strong>{aluno.turma_turno || '—'}</strong>
            </div>
          </div>
        </div>

        <div className="aluno-horario-doc-grid">{gradeTabela}</div>

        {componentes.length > 0 && (
          <div className="aluno-horario-doc-legend">
            <strong>LEGENDA:</strong>
            <span>
              {componentes.map(nome => `${abrevComponente(nome)} - ${nome.toUpperCase()}`).join(' · ')}
            </span>
          </div>
        )}

        <div className="aluno-doc-assinaturas">
          <p className="aluno-doc-cidade-data">Lábrea-AM, {dataEmissao}</p>
          <div className="aluno-doc-assinaturas-linhas">
            <div>
              <span className="dec-assinatura-linha" />
              <small>DIRETOR(A)</small>
              <em>{diretorExibicao || '—'}</em>
            </div>
            <div>
              <span className="dec-assinatura-linha" />
              <small>SECRETÁRIO(A) ESCOLAR</small>
              <em>{secretarioExibicao || '—'}</em>
            </div>
          </div>
        </div>
        <p className="aluno-horario-doc-foot">
          Horário emitido através do Portal do Aluno em {dataEmissao} às {horaEmissao}.
        </p>
      </div>
    </div>
  );
}
