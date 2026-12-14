import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function stripMediaPrintBlocks(css: string): string {
  let result = '';
  let index = 0;

  while (index < css.length) {
    const mediaStart = css.indexOf('@media print', index);
    if (mediaStart === -1) {
      result += css.slice(index);
      break;
    }

    result += css.slice(index, mediaStart);

    const openBrace = css.indexOf('{', mediaStart);
    if (openBrace === -1) {
      break;
    }

    let depth = 1;
    let cursor = openBrace + 1;
    while (cursor < css.length && depth > 0) {
      if (css[cursor] === '{') depth += 1;
      else if (css[cursor] === '}') depth -= 1;
      cursor += 1;
    }

    index = cursor;
  }

  return result;
}

describe('Portal do Aluno - CSS de captura em PDF fora de @media print', () => {
  const portalCssPath = path.resolve(process.cwd(), 'src/portal.css');
  const fullCss = fs.readFileSync(portalCssPath, 'utf8');
  const screenCss = stripMediaPrintBlocks(fullCss);

  it('mantém os documentos oficiais ocultos na tela até impressão ou captura', () => {
    expect(screenCss).toMatch(
      /\.aluno-declaracao-doc,\s*\.aluno-horario-doc,\s*\.aluno-historico-doc\s*\{[^}]*display:\s*none/i,
    );
  });

  it('define os estilos de cabeçalho, identificação, tabelas e rodapé fora de @media print', () => {
    expect(screenCss).toContain('.aluno-horario-doc-header');
    expect(screenCss).toMatch(/\.aluno-horario-doc-brand img\s*\{[^}]*width:\s*72px[^}]*height:\s*72px/i);
    expect(screenCss).toContain('.aluno-horario-doc-title');
    expect(screenCss).toContain('.aluno-horario-doc-aluno .row');
    expect(screenCss).toContain('.aluno-historico-doc-block');
    expect(screenCss).toContain('.aluno-historico-doc-anos');
    expect(screenCss).toContain('.aluno-historico-doc-detail');
    expect(screenCss).toContain('.aluno-historico-doc-detail-cell');
    expect(screenCss).toContain('.aluno-horario-doc-foot');
  });

  it('fixa o rodapé do Horário Escolar, do Histórico Escolar e das Declarações no final da página A4 e preserva a borda direita da última coluna', () => {
    expect(screenCss).toMatch(
      /\.aluno-horario-doc\[data-pdf-capture=['"]true['"]\],\s*\.aluno-historico-doc\[data-pdf-capture=['"]true['"]\],\s*\.aluno-declaracao-doc\[data-pdf-capture=['"]true['"]\]\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column[^}]*min-height:\s*295mm/i,
    );
    expect(screenCss).toMatch(
      /\.aluno-horario-doc\[data-pdf-capture=['"]true['"]\]\s+\.aluno-doc-assinaturas\s*\{[^}]*margin-top:\s*auto[^}]*margin-bottom:\s*112px/i,
    );
    expect(screenCss).toMatch(
      /\.aluno-historico-doc\[data-pdf-capture=['"]true['"]\]\s+\.aluno-doc-assinaturas,\s*\.aluno-declaracao-doc\[data-pdf-capture=['"]true['"]\]\s+\.aluno-doc-assinaturas\s*\{[^}]*margin-top:\s*auto[^}]*margin-bottom:\s*168px/i,
    );
    expect(screenCss).toMatch(
      /\.aluno-horario-doc-grid\s+\.aluno-horario-grid\s+td:last-child\s*\{[^}]*border-right:\s*1px\s+solid\s+#000/i,
    );
    expect(screenCss).toMatch(
      /\.aluno-horario-doc-grid\s+\.aluno-horario-grid\s+tbody\s+th\s*\{[^}]*text-align:\s*center/i,
    );
  });

  it('remove cidade/data redundante e o sufixo Escolar nas assinaturas do Horário Escolar', () => {
    const horarioTabPath = path.resolve(process.cwd(), 'src/components/portal/HorarioTab.tsx');
    const horarioTabSource = fs.readFileSync(horarioTabPath, 'utf8');

    expect(horarioTabSource).not.toContain('aluno-doc-cidade-data');
    expect(horarioTabSource).not.toContain('Lábrea-AM');
    expect(horarioTabSource).not.toContain('SECRETÁRIO(A) ESCOLAR');
    expect(horarioTabSource).toContain('<small>SECRETÁRIO(A)</small>');
    expect(horarioTabSource.indexOf('<small>SECRETÁRIO(A)</small>')).toBeLessThan(
      horarioTabSource.indexOf('<small>DIRETOR(A)</small>'),
    );
  });

  it('remove cidade/data redundante e configura rodapé e assinaturas do BoletimDocumento', () => {
    const boletimDocPath = path.resolve(process.cwd(), 'src/components/boletim/BoletimDocumento.tsx');
    const boletimDocSource = fs.readFileSync(boletimDocPath, 'utf8');
    const boletimTabPath = path.resolve(process.cwd(), 'src/components/portal/BoletimTab.tsx');
    const boletimTabSource = fs.readFileSync(boletimTabPath, 'utf8');

    expect(boletimDocSource).not.toContain('aluno-doc-cidade-data');
    expect(boletimDocSource).not.toContain('Lábrea-AM');
    expect(boletimDocSource).toContain('aluno-horario-doc-foot');
    expect(boletimDocSource).toContain('Documento gerado em');
    expect(boletimTabSource).toMatch(
      /\.boletim-captura\s+#boletim-view\s+\.aluno-doc-assinaturas\s*\{[^}]*margin-bottom:\s*112px/i,
    );
  });

  it('remove cidade/data redundante, sufixo Escolar e ordena Secretário(a) à esquerda e Diretor(a) à direita no Histórico Escolar', () => {
    const historicoTabPath = path.resolve(process.cwd(), 'src/components/portal/HistoricoTab.tsx');
    const historicoTabSource = fs.readFileSync(historicoTabPath, 'utf8');

    expect(historicoTabSource).not.toContain('aluno-doc-cidade-data');
    expect(historicoTabSource).not.toContain('Lábrea-AM');
    expect(historicoTabSource).not.toContain('SECRETÁRIO(A) ESCOLAR');
    expect(historicoTabSource).toContain('<small>SECRETÁRIO(A)</small>');
    expect(historicoTabSource.indexOf('<small>SECRETÁRIO(A)</small>')).toBeLessThan(
      historicoTabSource.indexOf('<small>DIRETOR(A)</small>'),
    );
  });

  it('remove cidade/data redundante, sufixo Escolar e ordena Secretário(a) à esquerda e Diretor(a) à direita nas Declarações', () => {
    const declaracaoTabPath = path.resolve(process.cwd(), 'src/components/portal/DeclaracaoTab.tsx');
    const declaracaoTabSource = fs.readFileSync(declaracaoTabPath, 'utf8');

    expect(declaracaoTabSource).not.toContain('aluno-doc-cidade-data');
    expect(declaracaoTabSource).not.toContain('Lábrea-AM');
    expect(declaracaoTabSource).not.toContain('SECRETÁRIO(A) ESCOLAR');
    expect(declaracaoTabSource).toContain('<small>SECRETÁRIO(A)</small>');
    expect(declaracaoTabSource.indexOf('<small>SECRETÁRIO(A)</small>')).toBeLessThan(
      declaracaoTabSource.indexOf('<small>DIRETOR(A)</small>'),
    );
    expect(declaracaoTabSource).toContain('aluno-declaracao-doc is-${documento}');
  });

  it('compacta a Guia de Transferência para caber em uma única página A4', () => {
    expect(screenCss).toMatch(
      /\.aluno-declaracao-doc\.is-transferencia\s+\.dec-corpo\s*\{[^}]*min-height:\s*0/i,
    );
    expect(screenCss).toMatch(
      /\.aluno-declaracao-doc\.is-transferencia\[data-pdf-capture=['"]true['"]\]\s+\.aluno-doc-assinaturas\s*\{[^}]*margin-bottom:\s*64px/i,
    );
  });
});
