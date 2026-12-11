import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useStyles, type, radius } from '../theme';

// A deliberately small Markdown renderer for chat replies: headings, bullet and
// numbered lists, fenced code, **bold**, *italic* and `code`. Anything else is
// shown as plain text, so an unexpected format never breaks a message.

// Underscores are left alone so names like run_mac.sh survive intact.
const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g;

function Inline({ text, styles }) {
  const parts = text.split(INLINE).filter((p) => p !== '');
  return parts.map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**')) {
      return <Text key={i} style={styles.bold}>{p.slice(2, -2)}</Text>;
    }
    if (p.startsWith('`') && p.endsWith('`')) {
      return <Text key={i} style={styles.inlineCode}>{p.slice(1, -1)}</Text>;
    }
    if (p.length > 2 && p.startsWith('*') && p.endsWith('*')) {
      return <Text key={i} style={styles.italic}>{p.slice(1, -1)}</Text>;
    }
    return p;
  });
}

// Group raw lines into blocks so lists and code keep their own layout.
function toBlocks(source) {
  const blocks = [];
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      const code = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) code.push(lines[i++]);
      blocks.push({ kind: 'code', text: code.join('\n') });
      continue;
    }
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    const numbered = line.match(/^\s*(\d+)[.)]\s+(.*)$/);
    if (heading) blocks.push({ kind: 'heading', text: heading[1] });
    else if (bullet) blocks.push({ kind: 'bullet', text: bullet[1] });
    else if (numbered) blocks.push({ kind: 'numbered', marker: numbered[1] + '.', text: numbered[2] });
    else if (line.trim() === '') blocks.push({ kind: 'gap' });
    else blocks.push({ kind: 'para', text: line });
  }
  // Collapse runs of blank lines.
  return blocks.filter((b, i) => !(b.kind === 'gap' && (i === 0 || blocks[i - 1].kind === 'gap')));
}

export default function Markdown({ children, color }) {
  const styles = useStyles(makeStyles);
  const textColor = color ? { color } : null;
  const blocks = toBlocks(String(children || ''));

  return (
    <View>
      {blocks.map((b, i) => {
        switch (b.kind) {
          case 'gap':
            return <View key={i} style={styles.gap} />;
          case 'heading':
            return (
              <Text key={i} style={[styles.body, styles.heading, textColor]} selectable>
                <Inline text={b.text} styles={styles} />
              </Text>
            );
          case 'bullet':
          case 'numbered':
            return (
              <View key={i} style={styles.listRow}>
                <Text style={[styles.body, styles.marker, textColor]}>{b.kind === 'bullet' ? '•' : b.marker}</Text>
                <Text style={[styles.body, styles.flex, textColor]} selectable>
                  <Inline text={b.text} styles={styles} />
                </Text>
              </View>
            );
          case 'code':
            return (
              <View key={i} style={styles.codeBlock}>
                <Text style={styles.codeText} selectable>{b.text}</Text>
              </View>
            );
          default:
            return (
              <Text key={i} style={[styles.body, textColor]} selectable>
                <Inline text={b.text} styles={styles} />
              </Text>
            );
        }
      })}
    </View>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    flex: { flex: 1 },
    body: { ...type.body, color: c.text },
    heading: { fontWeight: '700', marginTop: 4, marginBottom: 2 },
    bold: { fontWeight: '700' },
    italic: { fontStyle: 'italic' },
    inlineCode: { ...type.mono, fontSize: 14, backgroundColor: c.surfaceAlt, color: c.text },
    gap: { height: 8 },
    listRow: { flexDirection: 'row', marginVertical: 1 },
    marker: { width: 22, color: c.textMuted },
    codeBlock: { backgroundColor: c.surfaceAlt, borderRadius: radius.sm, padding: 12, marginVertical: 6 },
    codeText: { ...type.mono, fontSize: 13, lineHeight: 19, color: c.text },
  });
