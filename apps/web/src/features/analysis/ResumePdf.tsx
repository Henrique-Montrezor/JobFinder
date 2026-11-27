import { Document, Page, StyleSheet, Text, View, pdf } from '@react-pdf/renderer';
import type { Language, ResumeVariant } from '@jobfinder/core';

const styles = StyleSheet.create({
  sourcePage: { paddingTop: 46, paddingRight: 52, paddingBottom: 52, paddingLeft: 52, fontFamily: 'Helvetica', color: '#172321' },
  atsPage: { paddingTop: 42, paddingRight: 48, paddingBottom: 48, paddingLeft: 48, fontFamily: 'Helvetica', color: '#111111' },
  sourceTitle: { marginBottom: 8, fontSize: 22, fontFamily: 'Helvetica-Bold', color: '#075d56' },
  atsTitle: { marginBottom: 12, fontSize: 20, fontFamily: 'Helvetica-Bold', color: '#111111' },
  section: { marginTop: 14 },
  sourceHeading: { marginBottom: 6, paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: '#b8d5c9', fontSize: 11, fontFamily: 'Helvetica-Bold', color: '#075d56', textTransform: 'uppercase' },
  atsHeading: { marginBottom: 6, paddingBottom: 3, borderBottomWidth: 1, borderBottomColor: '#555555', fontSize: 11, fontFamily: 'Helvetica-Bold', color: '#111111', textTransform: 'uppercase' },
  bulletRow: { display: 'flex', flexDirection: 'row', marginBottom: 4 },
  bulletMark: { width: 12, fontSize: 9 },
  body: { flexGrow: 1, fontSize: 9, lineHeight: 1.4 },
});

export function getResumeTitle(language: Language): string {
  return language === 'pt' ? 'Currículo adaptado' : 'Tailored resume';
}

function ResumeDocument({ variant, language }: { variant: ResumeVariant; language: Language }) {
  const isAts = variant.style === 'ats';
  const titleStyle = isAts ? styles.atsTitle : styles.sourceTitle;
  const headingStyle = isAts ? styles.atsHeading : styles.sourceHeading;

  return (
    <Document title={getResumeTitle(language)} author="JobFinder">
      <Page size="A4" style={isAts ? styles.atsPage : styles.sourcePage}>
        <Text style={titleStyle}>{getResumeTitle(language)}</Text>
        {variant.sections.map((section, sectionIndex) => (
          <View style={styles.section} key={`${section.heading}-${sectionIndex}`}>
            <Text style={headingStyle}>{section.heading}</Text>
            {section.bullets.map((bullet, bulletIndex) => (
              <View style={styles.bulletRow} key={`${sectionIndex}-${bulletIndex}`}>
                <Text style={styles.bulletMark}>{isAts ? '-' : '•'}</Text>
                <Text style={styles.body}>{bullet.text}</Text>
              </View>
            ))}
          </View>
        ))}
      </Page>
    </Document>
  );
}

export async function createResumePdf(variant: ResumeVariant, language: Language): Promise<Blob> {
  if (variant.sections.length === 0 || !variant.sections.some((section) => section.bullets.some((bullet) => bullet.text.trim()))) {
    throw new Error('Resume has no printable content.');
  }
  return pdf(<ResumeDocument variant={variant} language={language} />).toBlob();
}

export function downloadResumePdf(blob: Blob, style: ResumeVariant['style']): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = style === 'ats' ? 'JobFinder-resume-ats.pdf' : 'JobFinder-resume-source-like.pdf';
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}
