import React, { useState, useRef } from 'react';
import {
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Download,
  Info,
  Layers,
} from 'lucide-react';
import { useToast } from './Toast';
import { downloadCsvFile, validateImportFile } from '../../utils/csvImportExport';
import { Modal } from '../ui/UIPrimitives';

export interface PreviewColumn<T> {
  header: string;
  accessor: (item: T) => React.ReactNode;
}

interface ImportCsvModalProps<T> {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle: string;
  templateFileName: string;
  templateCsvContent: string;
  parseFn: (text: string) => { valid: T[]; errors: string[] };
  onSave: (items: T[]) => Promise<void>;
  previewColumns: PreviewColumn<T>[];
  entityNamePlural: string;
}

export default function ImportCsvModal<T>({
  isOpen,
  onClose,
  title,
  subtitle,
  templateFileName,
  templateCsvContent,
  parseFn,
  onSave,
  previewColumns,
  entityNamePlural
}: ImportCsvModalProps<T>) {
  const { showSuccess, showError, showWarning } = useToast();

  const [activeTab, setActiveTab] = useState<'file' | 'text'>('file');
  const [fileText, setFileText] = useState('');
  const [fileName, setFileName] = useState('');
  const [parsedItems, setParsedItems] = useState<T[]>([]);
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const processText = (text: string) => {
    setFileText(text);
    const { valid, errors } = parseFn(text);
    setParsedItems(valid);
    setParseErrors(errors);
  };

  const readImportFile = (file: File) => {
    const validationError = validateImportFile(file);
    if (validationError) {
      showError(validationError);
      return;
    }
    setFileName(file.name);
    try {
      const reader = new FileReader();
      reader.onload = (event) => {
        const text = (event.target?.result as string) || '';
        processText(text);
      };
      reader.readAsText(file, 'utf-8');
    } catch {
      showError('Erro ao ler o arquivo selecionado.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    readImportFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      readImportFile(file);
    }
  };

  const handleDownloadTemplate = () => {
    downloadCsvFile(templateCsvContent, templateFileName);
    showSuccess('Modelo de planilha baixado! Abra no Excel ou Google Sheets para preencher.');
  };

  const handleConfirmSave = async () => {
    if (parsedItems.length === 0) {
      showWarning('Nenhum registro válido identificado para importar.');
      return;
    }

    setImporting(true);
    try {
      await onSave(parsedItems);
      showSuccess(`Sucesso! ${parsedItems.length} ${entityNamePlural} foram importados.`);
      onClose();
    } catch (err: unknown) {
      console.error(err);
      const msg = err instanceof Error ? err.message : 'Erro ao gravar no banco.';
      showError(`Falha na importação: ${msg}`);
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      description={subtitle}
      icon={<Upload size={18} />}
      size="xl"
      disableBackdropClose={importing}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3 w-full">
          <div className="text-xs text-[var(--dd-ink-muted)]">
            {parsedItems.length > 0 ? (
              <span className="font-semibold text-[var(--dd-status-done)]">
                ✓ {parsedItems.length} {entityNamePlural} prontos para importação
              </span>
            ) : (
              <span>Carregue ou cole uma planilha para visualizar a prévia</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="dd-btn-secondary !min-h-9 !text-xs"
              title="Baixar planilha de exemplo com as colunas corretas"
            >
              <Download className="w-3.5 h-3.5" />
              Baixar modelo
            </button>
            <button type="button" onClick={onClose} disabled={importing} className="dd-btn-secondary !min-h-9 !text-xs">
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmSave}
              disabled={importing || parsedItems.length === 0}
              className="dd-btn-primary !min-h-9 !text-xs"
            >
              {importing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {importing ? 'Importando registros...' : `Confirmar e gravar (${parsedItems.length})`}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="flex bg-[var(--dd-surface-subtle)] border border-[var(--dd-border)] p-1 rounded-xl max-w-xs">
          <button
            type="button"
            onClick={() => setActiveTab('file')}
            className={`flex-1 py-1.5 px-3 text-xs font-semibold rounded-lg transition-colors ${
              activeTab === 'file'
                ? 'bg-[var(--dd-surface)] text-[var(--dd-ink)] shadow-[var(--dd-shadow-xs)]'
                : 'text-[var(--dd-ink-muted)] hover:text-[var(--dd-ink)]'
            }`}
          >
            Enviar arquivo
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('text')}
            className={`flex-1 py-1.5 px-3 text-xs font-semibold rounded-lg transition-colors ${
              activeTab === 'text'
                ? 'bg-[var(--dd-surface)] text-[var(--dd-ink)] shadow-[var(--dd-shadow-xs)]'
                : 'text-[var(--dd-ink-muted)] hover:text-[var(--dd-ink)]'
            }`}
          >
            Colar dados
          </button>
        </div>

        {activeTab === 'file' ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-colors flex flex-col items-center justify-center gap-3 ${
              isDragOver
                ? 'border-[var(--dd-primary)] bg-[var(--dd-primary-soft)]'
                : 'border-[var(--dd-border-strong)] hover:border-[var(--dd-primary)] bg-[var(--dd-surface-subtle)]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv, .txt, .tsv"
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="p-3 bg-[var(--dd-surface)] rounded-xl border border-[var(--dd-border)] text-[var(--dd-primary)]">
              <FileSpreadsheet className="w-7 h-7" />
            </div>
            <div>
              <p className="font-semibold text-[var(--dd-ink)] text-sm">
                {fileName ? fileName : 'Arraste e solte o arquivo CSV / Planilha aqui'}
              </p>
              <p className="text-xs text-[var(--dd-ink-muted)] mt-1">
                Ou clique para selecionar um arquivo (.csv ou .txt)
              </p>
            </div>
          </div>
        ) : (
          <div>
            <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)] mb-1.5">
              Cole o texto delimitado (com cabeçalhos na primeira linha):
            </label>
            <textarea
              value={fileText}
              onChange={(e) => processText(e.target.value)}
              placeholder={'Exemplo:\nNome da Escola;Distrito;INEP\nEscola Exemplo 1;Centro;12345678'}
              rows={6}
              className="dd-textarea text-xs"
            />
          </div>
        )}

        {fileText && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="p-3.5 bg-[var(--dd-surface-subtle)] border border-[var(--dd-border)] rounded-xl">
              <div className="flex items-center gap-2 text-[var(--dd-ink-muted)] text-xs font-semibold">
                <Layers className="w-4 h-4" />
                <span>Linhas válidas</span>
              </div>
              <div className="text-2xl font-bold text-[var(--dd-ink)] dd-tabular mt-1">{parsedItems.length}</div>
            </div>

            <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/25 rounded-xl">
              <div className="flex items-center gap-2 text-[var(--dd-status-done)] text-xs font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                <span>Prontos para gravar</span>
              </div>
              <div className="text-2xl font-bold text-[var(--dd-status-done)] dd-tabular mt-1">{parsedItems.length}</div>
            </div>

            <div className="p-3.5 bg-amber-500/10 border border-amber-500/25 rounded-xl col-span-2 sm:col-span-1">
              <div className="flex items-center gap-2 text-[var(--dd-status-partial)] text-xs font-semibold">
                <AlertTriangle className="w-4 h-4" />
                <span>Alertas / ignorados</span>
              </div>
              <div className="text-2xl font-bold text-[var(--dd-status-partial)] dd-tabular mt-1">{parseErrors.length}</div>
            </div>
          </div>
        )}

        {parseErrors.length > 0 && (
          <div className="p-4 bg-amber-500/10 border border-amber-500/25 rounded-xl space-y-1.5 max-h-32 overflow-y-auto text-xs text-[var(--dd-status-partial)]">
            <div className="font-bold flex items-center gap-1.5">
              <Info className="w-4 h-4" />
              Linhas com inconformidades ignoradas:
            </div>
            <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
              {parseErrors.slice(0, 5).map((err, i) => (
                <li key={i}>{err}</li>
              ))}
              {parseErrors.length > 5 && <li>...e mais {parseErrors.length - 5} linha(s) ignoradas.</li>}
            </ul>
          </div>
        )}

        {parsedItems.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-[var(--dd-ink-muted)]">
              Prévia dos primeiros registros ({Math.min(parsedItems.length, 6)} de {parsedItems.length})
            </h4>
            <div className="dd-table-wrap max-h-56 overflow-auto">
              <table className="dd-table text-xs">
                <thead>
                  <tr>
                    <th>#</th>
                    {previewColumns.map((col, idx) => (
                      <th key={idx}>{col.header}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {parsedItems.slice(0, 6).map((item, rowIdx) => (
                    <tr key={rowIdx}>
                      <td className="dd-tabular text-[var(--dd-ink-muted)]">{rowIdx + 1}</td>
                      {previewColumns.map((col, colIdx) => (
                        <td key={colIdx} className="font-medium text-[var(--dd-ink)]">
                          {col.accessor(item)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
