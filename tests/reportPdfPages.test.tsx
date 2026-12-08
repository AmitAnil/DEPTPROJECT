import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToBuffer } from '@react-pdf/renderer';
import { ReportPDF } from '@/components/ReportPDF';

// A tall phone-screenshot shape (10 x 22 pixels, like 1080 x 2340).
const TALL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAWCAIAAAB2RJoKAAAAH0lEQVR4XmP8//8/A27AhEeOgWFUGjsYDTWsgLJgAQAtxgMpEbKepQAAAABJRU5ErkJggg==';

const pageCount = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;

describe('long reports', () => {
    // The "Guest Talk" report: a tall screenshot in every upload. Reports of about 10+ pages
    // crashed with "unsupported number: -1.44e+22" because of how the page footer was placed.
    it('renders a report with many tall uploaded pages', async () => {
        const upload = (n: number) => [{ id: 'f', name: 's.jpg', type: 'jpg', source: TALL, pages: Array(n).fill(TALL), jsonData: null }];
        const data = {
            activityTitle: 'Guest Talk', activityType: 'Seminar', date: '2026-11-16', endDate: '2026-11-16', venue: 'block 1',
            speakers: [{ name: 'Sujatha A K', about: 'Bio', photo: TALL, designation: 'Associate Professor' }],
            participantProfiles: [{ type: 'Student', count: '32' }],
            highlights: 'ads', summary: 'ASDD', organizersList: [{ name: 'Sujatha A K', designation: 'Associate Professor' }],
            activityPhotos: [{ url: TALL, caption: '' }, { url: TALL, caption: '' }],
            attendanceFiles: upload(4), brochureFiles: upload(3), approvalFiles: upload(3), feedbackFiles: upload(3),
        };
        const pdf = await renderToBuffer(<ReportPDF data={data as never} />);
        expect(pageCount(pdf)).toBeGreaterThanOrEqual(15);
    }, 60000);
});
