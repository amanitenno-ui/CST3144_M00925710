// Pure helpers: they receive arrays and return results without fetching data or changing Vue state.

// Build teacher filter options by joining each teacher's lessonIds to the lesson catalogue.
export function createTeacherOptions(lessons, teachers) {
    // map() transforms every teacher document into the smaller shape used by the dropdown.
    const linkedTeachers = teachers.map(teacher => {
        const lessonIds = lessons
            .filter(lesson => (teacher.lessonIds || []).some(id => String(id) === String(lesson.id)))
            .map(lesson => String(lesson.id))
        return {
            id: String(teacher.id),
            name: `${teacher.firstName || ''} ${teacher.lastName || ''}`.trim(),
            lessonIds
        }
    }).filter(teacher => teacher.name && teacher.lessonIds.length)
    if (linkedTeachers.length) return linkedTeachers

    // Lesson teacher names keep the filter useful before optional teacher records load.
    return [...new Set(lessons.map(lesson => lesson.teacher).filter(Boolean))]
        .map(name => ({
            id: String(name),
            name,
            lessonIds: lessons.filter(lesson => lesson.teacher === name).map(lesson => String(lesson.id))
        }))
}

export function filterLessons(lessons, filters = {}, teacherOptions = []) {
    // A lesson stays visible only when it matches every active filter.
    const teacher = teacherOptions.find(item => item.id === String(filters.teacherId || ''))
    // filter() keeps a lesson only if every selected condition evaluates to true.
    return lessons.filter(lesson => {
        const teacherMatches = !filters.teacherId || !teacher || teacher.lessonIds.includes(String(lesson.id))
        const subjectMatches = !filters.subject || lesson.subject === filters.subject
        const locationMatches = !filters.location || lesson.location === filters.location
        const price = Number(lesson.price)
        const minPriceMatches = filters.minimumPrice === '' || filters.minimumPrice === undefined || filters.minimumPrice === null
            || price >= Number(filters.minimumPrice)
        const maxPriceMatches = filters.maximumPrice === '' || filters.maximumPrice === undefined || filters.maximumPrice === null
            || price <= Number(filters.maximumPrice)
        const availabilityMatches = !filters.availability || filters.availability === 'all'
            || (filters.availability === 'available' && Number(lesson.availability) > 0)
            || (filters.availability === 'full' && Number(lesson.availability) <= 0)
        const minSpacesMatches = Number(lesson.availability) >= Number(filters.minimumSpaces || 0)
        return teacherMatches && subjectMatches && locationMatches
            && minPriceMatches && maxPriceMatches && availabilityMatches && minSpacesMatches
    })
}

export function sortLessons(lessons, field = 'subject', ascending = true) {
    // Sort a copy so the original lesson list remains unchanged.
    const direction = ascending ? 1 : -1
    // sort() comparator returns negative/positive/zero; direction flips primary order for descending.
    return [...lessons].sort((first, second) => {
        const firstValue = first[field]
        const secondValue = second[field]
        const primaryOrder = typeof firstValue === 'number'
            ? firstValue - Number(secondValue)
            : String(firstValue ?? '').localeCompare(String(secondValue ?? ''), undefined, { sensitivity: 'base' })
        if (primaryOrder !== 0) return primaryOrder * direction

        // Equal prices/spaces stay in a predictable subject and ID order.
        const subjectOrder = String(first.subject || '').localeCompare(String(second.subject || ''), undefined, { sensitivity: 'base' })
        return subjectOrder || Number(first.id) - Number(second.id)
    })
}
