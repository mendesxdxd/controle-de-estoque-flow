import { EstoqueAtualRow } from "@/types";
import { formatarMoeda } from "@/lib/utils";
import { paletesDe } from "@/lib/estoque";

/** A tipagem do jspdf-autotable nao expoe onde a tabela terminou, mas o plugin
 *  grava isso no doc -- dai o acesso declarado em vez de `any`. */
type DocComAutoTable = { lastAutoTable?: { finalY?: number } };

export function gerarPDF(rows: EstoqueAtualRow[], valorTotal: number, totalPaletes: number) {
  import("jspdf").then(({ default: jsPDF }) => {
    import("jspdf-autotable").then(({ default: autoTable }) => { try {
      const doc = new jsPDF({ orientation: "landscape" });
      const pageW = doc.internal.pageSize.getWidth();
      const pageH = doc.internal.pageSize.getHeight();
      const hoje = new Date().toLocaleDateString("pt-BR");

      // Fundo escuro na pagina inteira
      doc.setFillColor(9, 9, 11);
      doc.rect(0, 0, pageW, pageH, "F");

      // Faixa do header
      doc.setFillColor(18, 18, 21);
      doc.rect(0, 0, pageW, 28, "F");

      // Linha de destaque indigo abaixo do header
      doc.setFillColor(99, 102, 241);
      doc.rect(0, 28, pageW, 1, "F");

      // Logo / titulo
      doc.setFontSize(15);
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.text("FlowStock", 14, 13);

      doc.setFontSize(9);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(113, 113, 122);
      doc.text("Relatório de Estoque", 14, 21);

      // Data alinhada a direita
      doc.setFontSize(9);
      doc.setTextColor(113, 113, 122);
      doc.text(`Gerado em ${hoje}`, pageW - 14, 17, { align: "right" });

      autoTable(doc, {
        startY: 34,
        margin: { left: 14, right: 14 },
        head: [["Produto", "Categoria", "Un.", "Estoque Atual", "Paletes", "Mín.", "Custo Médio", "Valor em Estoque", "Status"]],
        body: rows.map((r) => [
          r.nome,
          r.categoria ?? "—",
          r.unidade,
          r.estoque_atual.toLocaleString("pt-BR"),
          paletesDe(r.estoque_atual, r.caixas_por_palete) !== null && r.estoque_atual > 0
            ? Number(paletesDe(r.estoque_atual, r.caixas_por_palete)!.toFixed(1)).toLocaleString("pt-BR") + " paletes"
            : "—",
          r.estoque_minimo.toLocaleString("pt-BR"),
          formatarMoeda(Number(r.custo_medio)),
          formatarMoeda(Number(r.valor_estoque)),
          r.estoque_atual <= r.estoque_minimo ? "Baixo" : "Ok",
        ]),
        headStyles: {
          fillColor: [24, 24, 27],
          textColor: [113, 113, 122],
          fontSize: 7.5,
          fontStyle: "bold",
          cellPadding: { top: 5, bottom: 5, left: 4, right: 4 },
        },
        bodyStyles: {
          fontSize: 8,
          textColor: [212, 212, 216],
          fillColor: [9, 9, 11],
          cellPadding: { top: 4, bottom: 4, left: 4, right: 4 },
        },
        footStyles: {
          fillColor: [18, 18, 21],
          textColor: [255, 255, 255],
          fontStyle: "bold",
          fontSize: 8,
          cellPadding: { top: 5, bottom: 5, left: 4, right: 4 },
        },
        alternateRowStyles: { fillColor: [18, 18, 21] },
        tableLineColor: [39, 39, 42],
        tableLineWidth: 0.1,
        tableWidth: "auto",
        columnStyles: {
          0: { cellWidth: 70 },
          1: { cellWidth: 22 },
          2: { cellWidth: 14 },
          3: { cellWidth: 26, halign: "right" },
          4: { cellWidth: 28, halign: "right" },
          5: { cellWidth: 16, halign: "right" },
          6: { cellWidth: 27, halign: "right" },
          7: { cellWidth: 48, halign: "right" },
          8: { cellWidth: 18, halign: "center" },
        },
        didParseCell: (data) => {
          if (data.section === "body" && data.column.index === 8) {
            const val = data.cell.raw as string;
            if (val === "Baixo") data.cell.styles.textColor = [248, 113, 113];
          }
          if (data.section === "body" && data.column.index === 3) {
            const row = rows[data.row.index];
            if (row && row.estoque_atual <= row.estoque_minimo) {
              data.cell.styles.textColor = [248, 113, 113];
            }
          }
        },
      });

      // Rodape da pagina
      doc.setFontSize(7.5);
      doc.setTextColor(63, 63, 70);
      doc.setFont("helvetica", "normal");
      doc.text("FlowStock — Sistema de Controle de Estoque", 14, pageH - 6);
      doc.text(hoje, pageW - 14, pageH - 6, { align: "right" });

      const finalY = ((doc as unknown as DocComAutoTable).lastAutoTable?.finalY ?? 34) + 8;

      doc.setFontSize(8);
      doc.setFont("helvetica", "normal");

      doc.setFont("helvetica", "bold");
      doc.setTextColor(255, 255, 255);

      if (totalPaletes > 0) {
        doc.text("Total em paletes", 14, finalY);
        doc.text(`${Number(totalPaletes.toFixed(1)).toLocaleString("pt-BR")} paletes`, 14, finalY + 6);

        doc.text("Valor total em estoque", 70, finalY);
        doc.text(formatarMoeda(valorTotal), 70, finalY + 6);
      } else {
        doc.text("Valor total em estoque", 14, finalY);
        doc.text(formatarMoeda(valorTotal), 14, finalY + 6);
      }

      doc.save(`estoque-${hoje.replace(/\//g, "-")}.pdf`);
    } catch (err) {
      console.error("Erro ao gerar PDF:", err);
    } });
  });
}
