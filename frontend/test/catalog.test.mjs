import assert from 'node:assert/strict'
import test from 'node:test'
import { createTeacherOptions, filterLessons, sortLessons } from '../catalog.mjs'

const lessons = [
    { id: 1001, subject: 'Mathematics', teacher: 'Aisha Khan', location: 'Hendon', price: 18, availability: 5 },
    { id: 1002, subject: 'Art', teacher: 'Daniel Roberts', location: 'Wembley', price: 25, availability: 3 },
    { id: 1003, subject: 'Biology', teacher: 'Daniel Roberts', location: 'Hendon', price: 22, availability: 0 },
    { id: 1004, subject: 'English', teacher: 'Aisha Khan', location: 'Wembley', price: 25, availability: 4 }
]

// Check that teacher joins and fallback options use stable lesson IDs.
test('teacher options use Atlas links and fall back to lesson teacher names', () => {
    const atlasTeachers = [
        { id: 2001, firstName: 'Aisha', lastName: 'Khan', lessonIds: [1001, 1004] },
        { id: 2002, firstName: 'Daniel', lastName: 'Roberts', lessonIds: [1002, 1003] }
    ]
    const linked = createTeacherOptions(lessons, atlasTeachers)
    assert.deepEqual(linked.map(teacher => teacher.lessonIds), [['1001', '1004'], ['1002', '1003']])
    const fallback = createTeacherOptions(lessons, [])
    assert.deepEqual(fallback.map(teacher => teacher.name), ['Aisha Khan', 'Daniel Roberts'])
    assert.deepEqual(fallback[0].lessonIds, ['1001', '1004'])
})

// Ensure all filter dimensions work together rather than independently replacing each other.
test('teacher, subject, location, price, and availability filters combine', () => {
    const teachers = createTeacherOptions(lessons, [
        { id: 2002, firstName: 'Daniel', lastName: 'Roberts', lessonIds: [1002, 1003] }
    ])
    const matches = filterLessons(lessons, {
        teacherId: '2002',
        subject: 'Art',
        location: 'Wembley',
        minimumPrice: 20,
        maximumPrice: 30,
        availability: 'available',
        minimumSpaces: 3
    }, teachers)
    assert.deepEqual(matches.map(lesson => lesson.id), [1002])
})

// Check both directions for each coursework sort field and confirm the input array is preserved.
test('all required sort fields support ascending and descending without mutating input', () => {
    const cases = [
        ['subject', [1002, 1003, 1004, 1001], [1001, 1004, 1003, 1002]],
        ['location', [1003, 1001, 1002, 1004], [1002, 1004, 1003, 1001]],
        ['price', [1001, 1003, 1002, 1004], [1002, 1004, 1003, 1001]],
        ['availability', [1003, 1002, 1004, 1001], [1001, 1004, 1002, 1003]]
    ]
    for (const [field, ascendingIds, descendingIds] of cases) {
        assert.deepEqual(sortLessons(lessons, field, true).map(lesson => lesson.id), ascendingIds)
        assert.deepEqual(sortLessons(lessons, field, false).map(lesson => lesson.id), descendingIds)
    }
    assert.deepEqual(lessons.map(lesson => lesson.id), [1001, 1002, 1003, 1004])
})
