import {htmlEscape} from 'escape-goat';

export class MissingValueError extends Error {
	constructor(key) {
		super(`Missing a value for ${key ? `the placeholder: ${key}` : 'a placeholder'}`, key);
		this.name = 'MissingValueError';
		this.key = key;
	}
}

export class MissingFilterError extends Error {
	constructor(filterName) {
		super(`Missing filter: ${filterName}`);
		this.name = 'MissingFilterError';
		this.filterName = filterName;
	}
}

// Capture the key and its optional filter chain. Each brace form has one capture group.
// Matches: {key} or {key | filter} or {{key | filter1 | filter2}}
const identifierStartPattern = '[a-z$_]';
const keyPattern = String.raw`(?:\d+|${identifierStartPattern}[\w\-.$\\]*)`;
const filterPattern = String.raw`(?:\|\s*${identifierStartPattern}[\w$]*\s*)*`;
// A closing brace immediately after a backslash belongs to a literal brace escape.
const keyWithFiltersPattern = String.raw`(${keyPattern}\s*${filterPattern})(?<!\\)`;

// Match both brace forms in one pass so substituted values stay literal. Braces and pipes delimit tokens, so a failed match cannot scan into the next placeholder or repartition a filter chain.
// Match literal brace escapes directly, leaving private-use characters in template text and values untouched.
const templatePattern = new RegExp(String.raw`\\([{}])|{{${keyWithFiltersPattern}}}?|{${keyWithFiltersPattern}}`, 'gi');

const unescapedDotPattern = /(?<!\\)\./;
const escapedDotPattern = /\\\./g;

export default function pupa(template, data, {ignoreMissing = false, transform = ({value}) => value, filters = {}} = {}) {
	if (typeof template !== 'string') {
		throw new TypeError(`Expected a \`string\` in the first argument, got \`${typeof template}\``);
	}

	const dataType = data === null ? 'null' : typeof data;
	if (dataType !== 'object') {
		throw new TypeError(`Expected an \`object\` or \`Array\` in the second argument, got \`${dataType}\``);
	}

	const handleMissing = (placeholder, ErrorType, name) => {
		if (ignoreMissing) {
			return placeholder;
		}

		throw new ErrorType(name);
	};

	return template.replace(templatePattern, (placeholder, escapedBrace, doubleBraced, singleBraced) => {
		// Emit a literal brace without its escape backslash.
		if (escapedBrace !== undefined) {
			return escapedBrace;
		}

		const isDoubleBraced = doubleBraced !== undefined;
		// Keep incomplete double-brace placeholders literal.
		if (isDoubleBraced && !placeholder.endsWith('}}')) {
			return placeholder;
		}

		const keyWithFilters = isDoubleBraced ? doubleBraced : singleBraced;
		// Parse filters from the key (e.g., "name | capitalize | upper")
		const [key, ...filterChain] = keyWithFilters.split('|').map(part => part.trim());

		// Navigate object path
		// Skip escaped dots when splitting, then remove their backslashes.
		let value = data;
		for (const segment of key.split(unescapedDotPattern)) {
			const property = segment.replace(escapedDotPattern, '.');
			// Equivalent to `value = value?.[property]`, using syntax supported by Node.js 12.
			value = value === null || value === undefined ? undefined : value[property];
		}

		// Apply filters
		for (const filterName of filterChain) {
			const filter = Object.prototype.hasOwnProperty.call(filters, filterName) ? filters[filterName] : undefined;

			if (!filter) {
				return handleMissing(placeholder, MissingFilterError, filterName);
			}

			if (value !== undefined) {
				value = filter(value);
			}
		}

		const transformedValue = transform({value, key});
		if (transformedValue === undefined) {
			return handleMissing(placeholder, MissingValueError, key);
		}

		const text = String(transformedValue);
		return isDoubleBraced ? htmlEscape(text) : text;
	});
}
