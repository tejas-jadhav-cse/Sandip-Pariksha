import Image from 'next/image';
import type {ReactNode} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {List, ListItem} from '@astryxdesign/core/List';
import {Divider} from '@astryxdesign/core/Divider';
import {VStack} from '@astryxdesign/core/Stack';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {type Block, type Inline, plain, publicSrc} from '@/lib/guides/markdown';

/**
 * A guide or the privacy notice, drawn with Astryx (Phase 2 §G8, D-141).
 *
 * Links to other Markdown files in the repository (the runbook) have no page
 * in the app, so they show as plain text; web and in-app links stay links.
 */

function inline(parts: readonly Inline[]): ReactNode {
  return parts.map((part, index) => {
    switch (part.kind) {
      case 'bold':
        return (
          <Text key={index} weight="semibold">
            {part.text}
          </Text>
        );
      case 'italic':
        // Astryx Text has no italic; the words are quoted labels, so medium weight.
        return (
          <Text key={index} weight="medium">
            {part.text}
          </Text>
        );
      case 'code':
        return (
          <Text key={index} type="code">
            {part.text}
          </Text>
        );
      case 'link':
        return part.href.endsWith('.md') || part.href.includes('.md#') ? (
          <Text key={index} weight="medium">
            {part.text}
          </Text>
        ) : (
          <AstryxLink key={index} href={part.href}>
            {part.text}
          </AstryxLink>
        );
      default:
        return part.text;
    }
  });
}

export function MarkdownDocument({blocks}: {blocks: readonly Block[]}) {
  return (
    <VStack gap={4}>
      {blocks.map((block, index) => {
        switch (block.kind) {
          case 'heading':
            return (
              <Heading key={index} level={block.level === 3 ? 3 : 2} id={block.id}>
                {inline(block.text)}
              </Heading>
            );
          case 'paragraph':
            return <Text key={index}>{inline(block.text)}</Text>;
          case 'list':
            return (
              <List key={index} listStyle={block.ordered ? 'decimal' : 'disc'} density="compact">
                {block.items.map((item, at) => (
                  <ListItem key={at} label={<Text>{inline(item)}</Text>} />
                ))}
              </List>
            );
          case 'note':
            return <Banner key={index} status="info" collapsible={false} title={plain(block.text)} />;
          case 'image':
            return (
              <Card key={index} padding={0}>
                <Image
                  src={publicSrc(block.src)}
                  alt={block.alt}
                  width={1280}
                  height={800}
                  sizes="(max-width: 1240px) 100vw, 1200px"
                  style={{width: '100%', height: 'auto'}}
                />
              </Card>
            );
          case 'table':
            return (
              <Card key={index} padding={0}>
                <Table density="compact" dividers="rows">
                  <TableHeader>
                    <TableRow>
                      {block.head.map((cell, at) => (
                        <TableHeaderCell key={at}>{inline(cell)}</TableHeaderCell>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {block.rows.map((row, at) => (
                      <TableRow key={at}>
                        {row.map((cell, col) => (
                          <TableCell key={col}>{inline(cell)}</TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            );
          case 'rule':
            return <Divider key={index} />;
        }
      })}
    </VStack>
  );
}
