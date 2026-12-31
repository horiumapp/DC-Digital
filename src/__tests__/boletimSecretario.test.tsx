// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import BoletimTab from '../components/portal/BoletimTab';

const baseAlunoData = {
  id: 'aluno-1',
  nome: 'ANTONY GABRIEL NASCIMENTO NERY',
  escola_nome: 'E.M.FRANCISCA GOMES MENDES',
  escola_inep: '12345678',
  escola_diretor: 'FRANCISCO LOPES DE OLIVEIRA',
  escola_endereco: 'RUA IRMÃO JOSÉ MARTINEZ, SN',
  turma_nome: '6º ANO A',
  turma_turno: 'MANHÃ',
  turma_ano: '2026',
  matricula: '040.639.482-26',
  data_nascimento: '01/01/2018',
  nome_responsavel: 'Maria Nery',
  endereco: 'Rua Central, 100',
  sexo: 'M',
  numero_aluno: 1,
  ensino_modalidade: 'ENSINO FUNDAMENTAL II (6º AO 9º ANO)',
};

describe('BoletimTab - Exibição de Secretário(a) e Diretor(a)', () => {
  afterEach(() => {
    cleanup();
  });

  it('deve renderizar o nome do secretário na assinatura e no cabeçalho quando fornecido', () => {
    const alunoComSecretario = {
      ...baseAlunoData,
      escola_secretario: 'Vinicius',
    };

    render(
      <BoletimTab
        alunoData={alunoComSecretario}
        notas={[]}
        frequencias={[]}
      />
    );

    // No cabeçalho deve exibir o secretário
    expect(screen.getByText(/SECRETÁRIO\(A\):/i)).toBeTruthy();

    // No rodapé: Secretário(a) à esquerda e Diretor(a) à direita
    expect(screen.getByText('SECRETÁRIO(A)')).toBeTruthy();
    const secNameElements = screen.getAllByText('Vinicius');
    expect(secNameElements.length).toBe(2); // 1 no cabeçalho e 1 na assinatura

    // O diretor também deve estar visível no cabeçalho e na assinatura
    expect(screen.getAllByText('FRANCISCO LOPES DE OLIVEIRA').length).toBe(2);
    expect(screen.getByText('DIRETOR(A)')).toBeTruthy();
  });

  it('deve utilizar fallback SECRETÁRIO(A) na assinatura quando o secretário não for informado', () => {
    const alunoSemSecretario = {
      ...baseAlunoData,
      escola_secretario: '',
    };

    render(
      <BoletimTab
        alunoData={alunoSemSecretario}
        notas={[]}
        frequencias={[]}
      />
    );

    // Na assinatura do rodapé, o cargo permanece SECRETÁRIO(A) (sem "ESCOLAR")
    expect(screen.getByText('SECRETÁRIO(A)')).toBeTruthy();
    expect(screen.queryByText('SECRETÁRIO(A) ESCOLAR')).toBeNull();

    // No cabeçalho, não deve exibir a linha SECRETÁRIO(A):
    expect(screen.queryByText(/SECRETÁRIO\(A\):/i)).toBeNull();
  });

  it('deve descartar strings placeholder como "Não localizado" e exibir fallbacks limpos', () => {
    const alunoComPlaceholder = {
      ...baseAlunoData,
      escola_diretor: 'Não localizado',
      escola_secretario: 'Não localizado',
    };

    render(
      <BoletimTab
        alunoData={alunoComPlaceholder}
        notas={[]}
        frequencias={[]}
      />
    );

    // A string "Não localizado" JAMAIS deve aparecer na tela
    expect(screen.queryByText(/não localizado/i)).toBeNull();

    // No cabeçalho: diretor exibe '---' e linha do secretário é ocultada
    expect(screen.getByText(/DIRETOR\(A\):/i)).toBeTruthy();
    expect(screen.queryByText(/SECRETÁRIO\(A\):/i)).toBeNull();

    // Nas assinaturas: Secretário(a) à esquerda e Diretor(a) à direita, sem "ESCOLAR"
    expect(screen.getByText('SECRETÁRIO(A)')).toBeTruthy();
    expect(screen.queryByText('SECRETÁRIO(A) ESCOLAR')).toBeNull();
    expect(screen.getAllByText('DIRETOR(A)').length).toBeGreaterThan(0);
  });

  it('dentro do Cursor oferece salvar PDF e não abre a janela de impressão', () => {
    const imprimir = vi.fn();
    vi.stubGlobal('print', imprimir);
    const original = navigator.userAgent;
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 Cursor Electron', configurable: true });

    render(
      <BoletimTab
        alunoData={baseAlunoData}
        notas={[]}
        frequencias={[]}
      />
    );

    expect(screen.getByRole('button', { name: /Salvar PDF/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Imprimir Boletim/i })).toBeNull();
    Object.defineProperty(navigator, 'userAgent', { value: original, configurable: true });
  });

  it('exibe a nota de Recup. Final e soma os 4 bimestres + recuperação no Total Final', () => {
    render(
      <BoletimTab
        alunoData={baseAlunoData}
        notas={[
          { disciplina: 'MATEMÁTICA', tipo: 'AV01', valor: 14.5, valor_maximo: 20, bimestre: '1º Bimestre', avaliacao_id: 1, parent_id: null },
          { disciplina: 'MATEMÁTICA', tipo: 'AV01', valor: 10.0, valor_maximo: 20, bimestre: '2º Bimestre', avaliacao_id: 2, parent_id: null },
          { disciplina: 'MATEMÁTICA', tipo: 'AV01', valor: 15.0, valor_maximo: 30, bimestre: '3º Bimestre', avaliacao_id: 3, parent_id: null },
          { disciplina: 'MATEMÁTICA', tipo: 'AV01', valor: 8.5, valor_maximo: 30, bimestre: '4º Bimestre', avaliacao_id: 4, parent_id: null },
          { disciplina: 'MATEMÁTICA', tipo: 'AV01', valor: 5.0, valor_maximo: 10, bimestre: 'Recuperação Final', avaliacao_id: 44, parent_id: null },
        ]}
        frequencias={[]}
      />
    );

    expect(screen.getAllByText('5.0').length).toBeGreaterThan(0);
    expect(screen.getAllByText('53.0').length).toBeGreaterThan(0);
  });

  it('nos Anos Iniciais exibe CÓDIGO INEP no cabeçalho, assinaturas no rodapé e calcula conceito AS/ANS', () => {
    const alunoAnosIniciais = {
      ...baseAlunoData,
      turma_nome: '1º ANO A',
      ensino_modalidade: 'ENSINO FUNDAMENTAL I (EF1) 1º AO 5º ANO',
      escola_secretario: 'Vinicius',
    };

    render(
      <BoletimTab
        alunoData={alunoAnosIniciais}
        notas={[
          { disciplina: 'MATEMÁTICA', tipo: 'AV01', valor: 14.5, valor_maximo: 20, bimestre: '1º Bimestre', avaliacao_id: 1, parent_id: null },
          { disciplina: 'MATEMÁTICA', tipo: 'AV01', valor: 10.0, valor_maximo: 20, bimestre: '2º Bimestre', avaliacao_id: 2, parent_id: null },
          { disciplina: 'MATEMÁTICA', tipo: 'AV01', valor: 15.0, valor_maximo: 30, bimestre: '3º Bimestre', avaliacao_id: 3, parent_id: null },
          { disciplina: 'MATEMÁTICA', tipo: 'AV01', valor: 8.5, valor_maximo: 30, bimestre: '4º Bimestre', avaliacao_id: 4, parent_id: null },
          { disciplina: 'MATEMÁTICA', tipo: 'AV01', valor: 5.0, valor_maximo: 10, bimestre: 'Recuperação Final', avaliacao_id: 44, parent_id: null },
        ]}
        frequencias={[]}
      />
    );

    expect(screen.getByText(/CÓDIGO INEP:/i)).toBeTruthy();
    expect(screen.queryByText(/SECRETÁRIO\(A\):/i)).toBeNull();
    expect(screen.getByText('SECRETÁRIO(A)')).toBeTruthy();
    expect(screen.getByText('DIRETOR(A)')).toBeTruthy();
    expect(screen.getAllByText('5.0').length).toBeGreaterThan(0);
    expect(screen.getAllByText('53.0').length).toBeGreaterThan(0);
    expect(screen.getAllByText('AS').length).toBeGreaterThan(0);
  });
});
