import React, { useState, useRef } from 'react';
import {
  Upload,
  FileText,
  CheckCircle,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Layers,
  Sparkles,
  Loader2,
  Filter,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useToast } from '../common/Toast';
import { parseCurriculoText, CurriculoParseResult, ParsedCurriculoItem } from '../../utils/curriculoParser';
import { validateImportFile } from '../../utils/csvImportExport';
import { Modal, StatusBadge } from '../ui/UIPrimitives';

interface ImportarCurriculoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export default function ImportarCurriculoModal({
  isOpen,
  onClose,
  onSuccess
}: ImportarCurriculoModalProps) {
  const { showSuccess, showError, showWarning } = useToast();

  const [activeTab, setActiveTab] = useState<'file' | 'text'>('file');
  const [fileText, setFileText] = useState('');
  const [fileName, setFileName] = useState('');
  const [parseResult, setParseResult] = useState<CurriculoParseResult | null>(null);
  const [substituirExistentes, setSubstituirExistentes] = useState(true);

  // Estados de importação
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0, percentage: 0 });

  // Filtros da prévia
  const [previewFilterAno, setPreviewFilterAno] = useState('');
  const [previewFilterDisciplina, setPreviewFilterDisciplina] = useState('');
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const validationError = validateImportFile(file);
    if (validationError) {
      showError(validationError);
      return;
    }
    setFileName(file.name);

    try {
      const readWithEncoding = (encoding: string): Promise<string> => {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = (event) => resolve((event.target?.result as string) || '');
          reader.onerror = reject;
          reader.readAsText(file, encoding);
        });
      };

      // Tenta ler como UTF-8 primeiro
      let content = await readWithEncoding('UTF-8');

      // Se houver caractere de substituição (\uFFFD), o arquivo está em ANSI/Windows-1252/Latin1
      if (content.includes('\uFFFD')) {
        const latin1Content = await readWithEncoding('ISO-8859-1');
        if (!latin1Content.includes('\uFFFD') || parseCurriculoText(latin1Content).records.length > parseCurriculoText(content).records.length) {
          content = latin1Content;
        }
      }

      setFileText(content || '');
      const parsed = parseCurriculoText(content || '');
      setParseResult(parsed);

      if (parsed.records.length === 0) {
        showWarning('Nenhum conteúdo curricular foi detectado no arquivo.');
      }
    } catch (err) {
      console.error('Erro ao ler arquivo:', err);
      showError('Erro ao ler o arquivo selecionado.');
    }
  }

  function handleParseManualText() {
    if (!fileText.trim()) {
      showWarning('Insira ou cole o conteúdo antes de processar.');
      return;
    }
    const parsed = parseCurriculoText(fileText);
    setParseResult(parsed);
    if (parsed.records.length === 0) {
      showWarning('Nenhum conteúdo curricular detectado. Verifique a formatação.');
    }
  }

  async function handleConfirmImport() {
    if (!parseResult || parseResult.records.length === 0) {
      showWarning('Nenhum dado para importar.');
      return;
    }

    setImporting(true);
    const records = parseResult.records;
    const total = records.length;
    setProgress({ current: 0, total, percentage: 0 });

    try {
      const itemsPayload = records.map((item: ParsedCurriculoItem) => ({
        modalidade: item.modalidade,
        ano: item.ano,
        disciplina: item.disciplina,
        bimestre: item.bimestre,
        nome: item.nome || 'Conteúdo Ministrado',
        objetos: item.objetos,
      }));

      setProgress({ current: Math.floor(total / 2), total, percentage: 50 });

      const { error: rpcError } = await supabase.rpc('import_curriculo_batch', {
        p_items: itemsPayload,
        p_substituir: substituirExistentes,
      });

      if (rpcError) throw rpcError;

      setProgress({ current: total, total, percentage: 100 });
      showSuccess(`Sucesso! ${total} unidades e ${parseResult.totalObjetos} conteúdos foram importados atomicamente.`);
      onSuccess();
      onClose();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erro ao importar currículo';
      console.error('Erro na importação do currículo:', err);
      showError(`Erro ao salvar no banco: ${message}`);
    } finally {
      setImporting(false);
    }
  }

  // Filtragem da prévia
  const filteredPreview = (parseResult?.records || []).filter(item => {
    if (previewFilterAno && item.ano !== previewFilterAno) return false;
    if (previewFilterDisciplina && item.disciplina !== previewFilterDisciplina) return false;
    return true;
  });

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Importar Conteúdos Curriculares (BNCC)"
      description="Carregue um arquivo TXT/CSV ou cole os conteúdos para importação automática em lote."
      icon={<Sparkles size={18} />}
      size="xl"
      disableBackdropClose={importing}
      footer={
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 w-full">
          <div className="text-xs text-[var(--dd-ink-muted)]">
            {parseResult?.records.length ? (
              <span className="flex items-center gap-1.5 text-[var(--dd-status-done)] font-semibold">
                <CheckCircle className="w-4 h-4" />
                {parseResult.records.length} unidades e {parseResult.totalObjetos} conteúdos prontos para salvar
              </span>
            ) : (
              <span className="flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4" />
                Aguardando arquivo ou texto
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
            <button type="button" onClick={onClose} disabled={importing} className="dd-btn-secondary">
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={importing || !parseResult || parseResult.records.length === 0}
              className="dd-btn-primary"
            >
              {importing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Importando...
                </>
              ) : (
                <>
                  <Layers className="w-4 h-4" />
                  Confirmar e Gravar Currículo
                </>
              )}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="flex bg-[var(--dd-surface-subtle)] border border-[var(--dd-border)] p-1 rounded-xl w-fit">
          <button
            type="button"
            onClick={() => setActiveTab('file')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'file'
                ? 'bg-[var(--dd-surface)] text-[var(--dd-primary)] shadow-[var(--dd-shadow-xs)]'
                : 'text-[var(--dd-ink-muted)] hover:text-[var(--dd-ink)]'
            }`}
          >
            <Upload className="w-4 h-4" />
            Arquivo TXT / CSV
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('text')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'text'
                ? 'bg-[var(--dd-surface)] text-[var(--dd-primary)] shadow-[var(--dd-shadow-xs)]'
                : 'text-[var(--dd-ink-muted)] hover:text-[var(--dd-ink)]'
            }`}
          >
            <FileText className="w-4 h-4" />
            Colar Texto
          </button>
        </div>

        {activeTab === 'file' && (
          <div
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-[var(--dd-primary-border)] bg-[var(--dd-primary-soft)] hover:border-[var(--dd-primary)] rounded-2xl p-8 text-center cursor-pointer transition-colors flex flex-col items-center justify-center gap-3"
          >
            <input type="file" ref={fileInputRef} onChange={handleFileChange} accept=".txt,.csv,.tsv" className="hidden" />
            <div className="p-3 bg-[var(--dd-surface)] rounded-xl border border-[var(--dd-border)] text-[var(--dd-primary)]">
              <Upload className="w-7 h-7" />
            </div>
            <div>
              <p className="font-semibold text-[var(--dd-ink)] text-sm">
                {fileName ? fileName : 'Clique aqui para selecionar o arquivo .txt ou .csv'}
              </p>
              <p className="text-xs text-[var(--dd-ink-muted)] mt-1">
                Suporta arquivos tabulados por série/bimestre (como Conteúdos.txt) ou planilhas delimitadas.
              </p>
            </div>
          </div>
        )}

        {activeTab === 'text' && (
          <div className="space-y-3">
            <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
              Cole o conteúdo tabulado ou CSV abaixo:
            </label>
            <textarea
              value={fileText}
              onChange={(e) => setFileText(e.target.value)}
              placeholder="Cole aqui o conteúdo do arquivo TXT ou planilha com cabeçalhos de disciplinas e bimestres..."
              rows={7}
              className="dd-textarea text-xs"
            />
            <button type="button" onClick={handleParseManualText} className="dd-btn-primary !text-xs">
              <Sparkles className="w-4 h-4" />
              Processar e Reconhecer
            </button>
          </div>
        )}

        {parseResult && parseResult.records.length > 0 && (
          <div className="space-y-5 pt-4 border-t border-[var(--dd-border)]">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="bg-[var(--dd-primary-soft)] p-3.5 rounded-xl border border-[var(--dd-primary-border)]">
                <span className="text-xs font-semibold text-[var(--dd-primary)]">Unidades</span>
                <p className="text-2xl font-bold text-[var(--dd-ink)] dd-tabular mt-1">{parseResult.records.length}</p>
                <span className="text-[11px] text-[var(--dd-ink-muted)]">Séries / Bimestres</span>
              </div>
              <div className="bg-emerald-500/10 p-3.5 rounded-xl border border-emerald-500/25">
                <span className="text-xs font-semibold text-[var(--dd-status-done)]">Conteúdos</span>
                <p className="text-2xl font-bold text-[var(--dd-ink)] dd-tabular mt-1">{parseResult.totalObjetos}</p>
                <span className="text-[11px] text-[var(--dd-ink-muted)]">Itens ministrados</span>
              </div>
              <div className="bg-[var(--dd-surface-subtle)] p-3.5 rounded-xl border border-[var(--dd-border)]">
                <span className="text-xs font-semibold text-[var(--dd-ink-muted)]">Séries/Anos</span>
                <p className="text-sm font-bold text-[var(--dd-ink)] mt-1.5 truncate">
                  {parseResult.anosEncontrados.join(', ')}
                </p>
                <span className="text-[11px] text-[var(--dd-ink-muted)] dd-tabular">{parseResult.anosEncontrados.length} séries</span>
              </div>
              <div className="bg-[var(--dd-surface-subtle)] p-3.5 rounded-xl border border-[var(--dd-border)]">
                <span className="text-xs font-semibold text-[var(--dd-ink-muted)]">Disciplinas</span>
                <p className="text-sm font-bold text-[var(--dd-ink)] mt-1.5 truncate">
                  {parseResult.disciplinasEncontradas.join(', ')}
                </p>
                <span className="text-[11px] text-[var(--dd-ink-muted)] dd-tabular">{parseResult.disciplinasEncontradas.length} disciplinas</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--dd-surface-subtle)] p-3.5 rounded-xl border border-[var(--dd-border)]">
              <div className="flex items-center gap-2 text-[var(--dd-ink-secondary)] text-xs font-semibold">
                <Filter className="w-4 h-4" />
                <span>Filtrar prévia:</span>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  value={previewFilterAno}
                  onChange={(e) => setPreviewFilterAno(e.target.value)}
                  className="dd-select !min-h-8 !py-1 !text-xs w-auto"
                >
                  <option value="">Todas as Séries</option>
                  {parseResult.anosEncontrados.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>

                <select
                  value={previewFilterDisciplina}
                  onChange={(e) => setPreviewFilterDisciplina(e.target.value)}
                  className="dd-select !min-h-8 !py-1 !text-xs w-auto"
                >
                  <option value="">Todas as Disciplinas</option>
                  {parseResult.disciplinasEncontradas.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {filteredPreview.slice(0, 50).map((item, idx) => {
                const isExpanded = expandedIndex === idx;
                return (
                  <div
                    key={idx}
                    className="bg-[var(--dd-surface)] border border-[var(--dd-border)] rounded-xl p-3"
                  >
                    <div
                      className="flex items-center justify-between cursor-pointer gap-2"
                      onClick={() => setExpandedIndex(isExpanded ? null : idx)}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge tone="primary">{item.ano}</StatusBadge>
                        <StatusBadge tone="success">{item.bimestre}</StatusBadge>
                        <StatusBadge tone="neutral">{item.disciplina}</StatusBadge>
                        <span className="text-xs text-[var(--dd-ink-muted)] dd-tabular">
                          ({item.objetos.length} conteúdos)
                        </span>
                      </div>
                      <button type="button" className="text-[var(--dd-ink-muted)] p-1">
                        {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="mt-3 pt-3 border-t border-[var(--dd-border)] space-y-1.5 pl-2">
                        {item.objetos.map((obj, oIdx) => (
                          <div key={oIdx} className="flex items-start gap-2 text-xs text-[var(--dd-ink-secondary)]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--dd-status-done)] mt-1.5 shrink-0" />
                            <span>{obj}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              {filteredPreview.length > 50 && (
                <p className="text-center text-xs text-[var(--dd-ink-muted)] py-2">
                  Mostrando os primeiros 50 itens da prévia ({filteredPreview.length} no total)...
                </p>
              )}
            </div>

            <div className="bg-[var(--dd-surface-subtle)] p-4 rounded-xl border border-[var(--dd-border)] flex items-start gap-3">
              <input
                type="checkbox"
                id="substituir"
                checked={substituirExistentes}
                onChange={(e) => setSubstituirExistentes(e.target.checked)}
                className="mt-0.5 rounded border-[var(--dd-border-strong)] w-4 h-4"
              />
              <label htmlFor="substituir" className="text-xs text-[var(--dd-ink-secondary)] cursor-pointer font-medium">
                Substituir registros curriculares já cadastrados para a mesma Série, Disciplina e Bimestre
                <span className="block text-[11px] text-[var(--dd-ink-muted)] mt-0.5">
                  Recomendado para evitar duplicações caso já tenha cadastrado testes anteriormente.
                </span>
              </label>
            </div>
          </div>
        )}

        {importing && (
          <div className="space-y-2.5 bg-[var(--dd-primary-soft)] p-4 rounded-xl border border-[var(--dd-primary-border)]">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--dd-ink)]">
              <span className="flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--dd-primary)]" />
                Gravando no banco de dados...
              </span>
              <span className="dd-tabular">
                {progress.current} / {progress.total} unidades ({progress.percentage}%)
              </span>
            </div>
            <div className="w-full bg-[var(--dd-surface)] rounded-full h-2.5 overflow-hidden">
              <div
                className="bg-[var(--dd-primary)] h-full rounded-full"
                style={{ width: `${progress.percentage}%`, transition: 'width 300ms ease' }}
              />
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
