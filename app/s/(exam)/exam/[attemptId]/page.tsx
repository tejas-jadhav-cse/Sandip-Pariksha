import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';

export default async function ExamScreenPage({params}: {params: Promise<{attemptId: string}>}) {
  const {attemptId} = await params;

  return (
    <Stack as="main" padding={6} vAlign="center" hAlign="center" minHeight="100dvh">
      <Card maxWidth={520} padding={6}>
        <Stack gap={2}>
          <Heading level={1}>Exam screen</Heading>
          <Text color="secondary">
            The board-style exam screen is built in milestone M7. Attempt {attemptId} cannot be
            opened yet.
          </Text>
        </Stack>
      </Card>
    </Stack>
  );
}
