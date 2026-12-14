/** Nome sugerido ao salvar PDF: Tipo_Nome do Aluno */
export function nomeArquivoRelatorioAluno(tipo: string, nomeAluno?: string | null): string {
  const tipoLimpo = String(tipo || 'Relatorio')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/[()[\]]+/g, '')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .trim() || 'Relatorio';
  const nome = String(nomeAluno || 'Aluno')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Aluno';
  return `${tipoLimpo}_${nome}`;
}

/** Define o título do documento para o nome do PDF e imprime. */
export function imprimirComNomeArquivo(nomeArquivo: string): void {
  const tituloAnterior = document.title;
  document.title = nomeArquivo;
  let restaurado = false;
  const restaurar = () => {
    if (restaurado) return;
    restaurado = true;
    document.title = tituloAnterior;
    window.removeEventListener('afterprint', restaurar);
  };
  window.addEventListener('afterprint', restaurar);
  window.print();
  // Só restaura bem depois, para o "Salvar como PDF" ainda ver o título.
  window.setTimeout(restaurar, 120000);
}

/** Coleta CSS já carregado de folhas <link rel="stylesheet"> para uso síncrono no clone do html2canvas. */
export function coletarEstilosLinkParaClone(): Map<string, string> {
  const mapaCssPorHref = new Map<string, string>();
  for (const sheet of Array.from(document.styleSheets)) {
    if (!sheet.href) continue;
    try {
      const regras = Array.from(sheet.cssRules || [])
        .map((r) => r.cssText)
        .join('\n');
      if (regras) {
        mapaCssPorHref.set(sheet.href, regras);
      }
    } catch {
      // Folha cross-origin sem CORS será aguardada via load no clone
    }
  }
  return mapaCssPorHref;
}

/**
 * Materializa <link rel="stylesheet"> como <style> no clone do html2canvas,
 * evitando que capturas em lote resolvam antes da aplicação do CSS no iframe.
 */
export async function prepararEstilosNoCloneHtml2Canvas(
  clonedDoc: Document,
  mapaPrecomputado?: Map<string, string>,
): Promise<void> {
  const mapa = mapaPrecomputado ?? coletarEstilosLinkParaClone();
  const links = Array.from(clonedDoc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'));
  const pendentes: Promise<void>[] = [];

  for (const link of links) {
    const hrefResolvido = link.href || link.getAttribute('href') || '';
    const hrefAttr = link.getAttribute('href') || '';
    const cssInline =
      mapa.get(hrefResolvido) ??
      Array.from(mapa.entries()).find(
        ([k]) => (hrefResolvido && k === hrefResolvido) || (hrefAttr && k.endsWith(hrefAttr)),
      )?.[1];

    if (cssInline) {
      const style = clonedDoc.createElement('style');
      style.setAttribute('data-html2canvas-inlined-link', hrefResolvido || hrefAttr);
      style.textContent = cssInline;
      link.parentNode?.insertBefore(style, link);
      link.remove();
    } else if (!link.sheet) {
      pendentes.push(
        new Promise<void>((resolve) => {
          const timer = window.setTimeout(resolve, 3000);
          const concluir = () => {
            window.clearTimeout(timer);
            resolve();
          };
          link.addEventListener('load', concluir, { once: true });
          link.addEventListener('error', concluir, { once: true });
        }),
      );
    }
  }

  if (pendentes.length > 0) {
    await Promise.all(pendentes);
  }
}

/** Gera PDF com nome de arquivo explícito (não depende do diálogo de impressão). */
export async function salvarElementoComoPdf(
  elementId: string,
  nomeArquivo: string,
): Promise<void> {
  const elemento = document.getElementById(elementId);
  if (!elemento) {
    throw new Error('Documento ainda não está pronto para salvar.');
  }

  const estiloAnterior = {
    display: elemento.style.display,
    position: elemento.style.position,
    left: elemento.style.left,
    top: elemento.style.top,
    width: elemento.style.width,
    zIndex: elemento.style.zIndex,
    background: elemento.style.background,
    color: elemento.style.color,
    boxSizing: elemento.style.boxSizing,
    padding: elemento.style.padding,
  };

  elemento.style.display = 'block';
  elemento.style.position = 'fixed';
  elemento.style.left = '-10000px';
  elemento.style.top = '0';
  elemento.style.width = '210mm';
  elemento.style.zIndex = '-1';
  elemento.style.background = '#fff';
  elemento.style.color = '#000';
  elemento.style.boxSizing = 'border-box';
  elemento.style.padding = '12mm';
  elemento.setAttribute('data-pdf-capture', 'true');

  try {
    const html2canvas = (await import('html2canvas-pro')).default;
    const { jsPDF } = await import('jspdf');
    const estilosLink = coletarEstilosLinkParaClone();
    const canvas = await html2canvas(elemento, {
      scale: 2,
      backgroundColor: '#ffffff',
      useCORS: true,
      logging: false,
      onclone: (clonedDoc) => prepararEstilosNoCloneHtml2Canvas(clonedDoc, estilosLink),
    });
    const pdf = new jsPDF('p', 'mm', 'a4');
    const largura = pdf.internal.pageSize.getWidth();
    const alturaPagina = pdf.internal.pageSize.getHeight();
    const alturaImagem = (canvas.height * largura) / canvas.width;
    const imagem = canvas.toDataURL('image/jpeg', 0.95);
    let restante = alturaImagem;
    let posicao = 0;
    pdf.addImage(imagem, 'JPEG', 0, posicao, largura, alturaImagem);
    restante -= alturaPagina;
    while (restante > 0) {
      posicao = restante - alturaImagem;
      pdf.addPage();
      pdf.addImage(imagem, 'JPEG', 0, posicao, largura, alturaImagem);
      restante -= alturaPagina;
    }
    const nome = nomeArquivo.toLowerCase().endsWith('.pdf') ? nomeArquivo : `${nomeArquivo}.pdf`;
    pdf.save(nome);
  } finally {
    elemento.style.display = estiloAnterior.display;
    elemento.style.position = estiloAnterior.position;
    elemento.style.left = estiloAnterior.left;
    elemento.style.top = estiloAnterior.top;
    elemento.style.width = estiloAnterior.width;
    elemento.style.zIndex = estiloAnterior.zIndex;
    elemento.style.background = estiloAnterior.background;
    elemento.style.color = estiloAnterior.color;
    elemento.style.boxSizing = estiloAnterior.boxSizing;
    elemento.style.padding = estiloAnterior.padding;
    elemento.removeAttribute('data-pdf-capture');
  }
}

/**
 * Prepara a impressão de um relatório ocultando o app (#root) e movendo
 * o nó imprimível para o body — evita página em branco / cabeçalho no
 * final da 1ª folha causados por layout invisível que ainda ocupa altura.
 */
export function imprimirRelatorio(elementId = 'printable-relatorio'): void {
  const relatorio = document.getElementById(elementId);
  const appRoot = document.getElementById('root');
  if (!relatorio) {
    window.print();
    return;
  }

  const marcador = document.createComment('relatorio-print-marker');
  const paiOriginal = relatorio.parentNode;
  paiOriginal?.insertBefore(marcador, relatorio);
  document.body.appendChild(relatorio);
  relatorio.setAttribute('data-printing', 'true');
  relatorio.style.display = 'block';
  if (appRoot) appRoot.style.display = 'none';
  document.body.classList.add('printing-relatorio');

  const restaurar = () => {
    document.body.classList.remove('printing-relatorio');
    if (appRoot) appRoot.style.display = '';
    relatorio.style.display = 'none';
    relatorio.removeAttribute('data-printing');
    if (marcador.parentNode) {
      marcador.parentNode.insertBefore(relatorio, marcador);
      marcador.remove();
    }
    window.removeEventListener('afterprint', restaurar);
  };

  window.addEventListener('afterprint', restaurar);
  window.print();
  window.setTimeout(() => {
    if (document.body.classList.contains('printing-relatorio')) {
      restaurar();
    }
  }, 1000);
}

/** CSS compartilhado do bloco @media print dos relatórios paisagem do professor. */
export const PRINT_RELATORIO_MEDIA_CSS = `
  @media print {
    @page { margin: 1cm; size: A4 landscape; }
    html, body {
      height: auto !important;
      overflow: visible !important;
      background: white !important;
      margin: 0 !important;
      padding: 0 !important;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    body.printing-relatorio #root {
      display: none !important;
    }
    body.printing-relatorio > #printable-relatorio,
    #printable-relatorio[data-printing='true'] {
      display: block !important;
      position: static !important;
      left: auto !important;
      top: auto !important;
      width: 100% !important;
      height: auto !important;
      margin: 0 !important;
      padding: 0 !important;
      background: white !important;
      overflow: visible !important;
      z-index: auto !important;
    }
    .no-print { display: none !important; }
    #printable-relatorio .doc-header {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    #printable-relatorio thead {
      display: table-header-group;
    }
    #printable-relatorio table.print-layout-table {
      width: 100% !important;
      height: 186mm !important;
      border: none !important;
      border-collapse: collapse !important;
      table-layout: auto !important;
      margin: 0 !important;
    }
    #printable-relatorio table.print-layout-table > tbody > tr > td.print-layout-cell,
    #printable-relatorio table.print-layout-table > tbody > tr > td.print-signatures-cell,
    #printable-relatorio table.print-layout-table > tfoot > tr > td.print-footer-space {
      border: none !important;
      padding: 0 !important;
      background: transparent !important;
    }
    #printable-relatorio table.print-layout-table > tbody > tr > td.print-layout-cell {
      vertical-align: top !important;
    }
    #printable-relatorio table.print-layout-table > tbody > tr > td.print-signatures-cell {
      vertical-align: bottom !important;
      height: 1px !important;
    }
    #printable-relatorio tfoot.print-layout-tfoot {
      display: table-footer-group !important;
    }
    #printable-relatorio table.print-layout-table > tfoot > tr > td.print-footer-space {
      height: 9mm !important;
    }
    #printable-relatorio .print-footer {
      position: fixed !important;
      bottom: 0 !important;
      left: 0 !important;
      right: 0 !important;
      height: 7mm !important;
      display: flex !important;
      align-items: flex-end !important;
      justify-content: space-between !important;
      margin: 0 !important;
      padding: 4px 0 0 !important;
      font-family: Arial, sans-serif !important;
      font-size: 7px !important;
      font-style: italic !important;
      color: #64748b !important;
      background: white !important;
      border-top: 0.5px solid #cbd5e1 !important;
      box-sizing: border-box !important;
    }
  }
`;
