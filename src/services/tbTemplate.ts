import writeXlsxFile from 'write-excel-file/browser';
import type { TenantPeriod } from '../../shared/trialBalance';
import { CURRENCIES, monthLabel, monthsBetween, TB_TEXT_COLUMNS } from './tbColumns';

/**
 * The Upload TB template (.xlsx): the Trial Balance page's account columns, a Currency drop-down, then one
 * column per month of the project period. The sheet is protected so the headers cannot be edited.
 */

/** rows that carry the currency drop-down */
const ROWS = 20_000;

/*
 * write-excel-file has no sheet protection or data validation of its own, so they are added to the XML.
 * Cell formats (<xf>): 0 is the default and 1 the header's; the two appended here leave a column open for typing.
 */
const TEXT_STYLE = 2;
const AMOUNT_STYLE = 3;
const unlocked = (numFmtId: number) =>
  `<xf numFmtId="${numFmtId}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyProtection="1"><protection locked="0"/></xf>`;

function templateFeature(currencyColumn: string) {
  return {
    files: {
      transform: {
        'xl/styles.xml': {
          transform: (xml: string) => xml.replace(/<cellXfs count="(\d+)">([\s\S]*?)<\/cellXfs>/, (_, count, xfs) => {
            if (Number(count) !== TEXT_STYLE) throw new Error('The template styles are not as expected');
            // 49 = text, so account codes keep leading zeros; 39 = #,##0.00 with negatives in brackets
            return `<cellXfs count="${AMOUNT_STYLE + 1}">${xfs}${unlocked(49)}${unlocked(39)}</cellXfs>`;
          }),
        },
        'xl/workbook.xml': {
          transform: (xml: string) => xml.replace('name="Currencies"', 'name="Currencies" state="hidden"'),
        },
        'xl/worksheets/sheet{id}.xml': {
          transform: (xml: string, _options: unknown, { sheetIndex }: { sheetIndex: number }) => {
            if (sheetIndex !== 0) return xml;
            let column = 0;
            const styled = xml.replace(/<col /g, () => `<col style="${column++ < TB_TEXT_COLUMNS.length ? TEXT_STYLE : AMOUNT_STYLE}" `);
            // the 0 attributes are what stays allowed; the password hash stops a one-click unprotect
            const protection = '<sheetProtection password="CC1A" sheet="1" objects="1" scenarios="1" '
              + 'formatColumns="0" formatRows="0" insertRows="0" deleteRows="0"/>';
            const validation = '<dataValidations count="1">'
              // typing is allowed; anything that is not on the list is refused
              + '<dataValidation type="list" allowBlank="1" showInputMessage="1" promptTitle="Currency" '
              + 'prompt="Type a code such as EUR, or pick from the list." showErrorMessage="1" errorStyle="stop" '
              + `errorTitle="Not a currency code" error="Type a 3-letter currency code such as EUR, or pick one from the list." sqref="${currencyColumn}2:${currencyColumn}${ROWS + 1}">`
              + `<formula1>Currencies!$A$1:$A$${CURRENCIES.length}</formula1></dataValidation></dataValidations>`;
            return styled.replace('</sheetData>', `</sheetData>${protection}${validation}`);
          },
        },
      },
    },
  };
}

export async function buildTbTemplate(period: TenantPeriod): Promise<Blob> {
  const months = monthsBetween(period.startMonth, period.endMonth);
  const header = [...TB_TEXT_COLUMNS, ...months.map(monthLabel)].map((value) => ({
    value, fontWeight: 'bold' as const, backgroundColor: '#1B3A5C', textColor: '#FFFFFF', align: 'center' as const,
  }));
  const currencyColumn = String.fromCharCode(65 + TB_TEXT_COLUMNS.indexOf('Currency'));

  return writeXlsxFile(
    [
      {
        sheet: 'Trial Balance', data: [header], stickyRowsCount: 1,
        columns: [20, 34, 34, 22, 14, ...months.map(() => 16)].map((width) => ({ width })),
      },
      { sheet: 'Currencies', data: CURRENCIES.map((value) => [{ value }]) },
    ],
    { features: [templateFeature(currencyColumn)] },
  ).toBlob();
}
