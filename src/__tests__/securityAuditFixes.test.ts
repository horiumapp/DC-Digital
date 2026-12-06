// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { exportProfessoresToCsv, validateImportFile, MAX_IMPORT_FILE_BYTES } from '../utils/csvImportExport';
import { getEscolaLogo, LOGO_PADRAO_SEMED } from '../utils/escolaUtils';
import DataExportButton from '../components/DataExportButton';

describe('Security Audit Fixes (Frontend & LGPD)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('mascara CPF de professores na exportação CSV com formatCpfObscured', () => {
    const csv = exportProfessoresToCsv([
      { nome: 'Maria Silva', email: 'maria@escola.gov.br', cpf: '12345678901' },
    ]);
    expect(csv).toContain('123.***.***-01');
    expect(csv).not.toContain('12345678901');
  });

  it('rejeita http:// e data:image/svg+xml em getEscolaLogo e aceita https://, local e raster data:', () => {
    expect(getEscolaLogo({ nome: 'Escola Teste', logo_url: 'http://inseguro.example/logo.png' })).toBe(LOGO_PADRAO_SEMED);
    expect(getEscolaLogo({ nome: 'Escola Teste', logo_url: 'data:image/svg+xml;base64,PHN2Zz4=' })).toBe(LOGO_PADRAO_SEMED);
    expect(getEscolaLogo({ nome: 'Escola Teste', logo_url: 'https://cdn.example/logo.png' })).toBe('https://cdn.example/logo.png');
    expect(getEscolaLogo({ nome: 'Escola Teste', logo_url: 'data:image/png;base64,iVBOR' })).toBe('data:image/png;base64,iVBOR');
  });

  it('valida extensão e tamanho máximo de arquivos em validateImportFile', () => {
    expect(validateImportFile({ name: 'alunos.csv', size: 1024 })).toBeNull();
    expect(validateImportFile({ name: 'curriculo.txt', size: 1024 })).toBeNull();
    expect(validateImportFile({ name: 'payload.exe', size: 1024 })).toContain('Formato');
    expect(validateImportFile({ name: 'gigante.csv', size: MAX_IMPORT_FILE_BYTES + 1 })).toContain('5 MB');
  });

  it('DataExportButton exporta JSON sem corromper valores iniciados por +, - ou = com apóstrofo CSV', async () => {
    let capturedHref = '';
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const el = origCreate(tagName);
      if (tagName === 'a') {
        vi.spyOn(el, 'setAttribute').mockImplementation((name: string, val: string) => {
          if (name === 'href') capturedHref = val;
        });
        vi.spyOn(el, 'click').mockImplementation(() => {});
      }
      return el;
    });

    render(
      <DataExportButton
        getData={async () => ({ telefone: '+5597999998888', codigo: '=SUM(1,2)' })}
        fileName="dados_teste.json"
      />
    );

    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(capturedHref).toContain('data:text/json'));

    const json = JSON.parse(decodeURIComponent(capturedHref.split(',')[1]));
    expect(json.telefone).toBe('+5597999998888');
    expect(json.codigo).toBe('=SUM(1,2)');
  });
});
