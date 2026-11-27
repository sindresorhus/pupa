import test from 'ava';
import pupa, {MissingValueError, MissingFilterError} from './index.js';

// Shared filters for testing
const filterOptions = {
	filters: {
		capitalize(value) {
			const text = String(value);
			return text.charAt(0).toUpperCase() + text.slice(1);
		},
		upper: value => String(value).toUpperCase(),
		lower: value => String(value).toLowerCase(),
		trim: value => String(value).trim(),
	},
};

test('basic functionality', t => {
	// Various data types
	t.is(pupa('{foo}', {foo: '!'}), '!');
	t.is(pupa('{foo}', {foo: 0}), '0');
	t.is(pupa('{fo-o}', {'fo-o': 0}), '0');

	// Multiple placeholders
	t.is(pupa('{foo}{bar}', {foo: '!', bar: '#'}), '!#');
	t.is(pupa('yo {foo} lol {bar} sup', {foo: '🦄', bar: '🌈'}), 'yo 🦄 lol 🌈 sup');

	// Nested properties and arrays
	t.is(pupa('{deeply.nested.value}', {deeply: {nested: {value: '#'}}}), '#');
	t.is(pupa('{0}{1}', ['!', '#']), '!#');
});

test('html escaping', t => {
	t.is(pupa('{{foo}}', {foo: '<script>alert("xss")</script>'}), '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
	t.is(pupa('{foo}{{bar}}', {foo: '!', bar: '<b>bold</b>'}), '!&lt;b&gt;bold&lt;/b&gt;');
	t.is(pupa('{{0}}{{1}}', ['<br>yo</br>', '<i>lol</i>']), '&lt;br&gt;yo&lt;/br&gt;&lt;i&gt;lol&lt;/i&gt;');
	t.is(pupa('{{text}}', {text: '"A & B" < \'C\' > &amp;'}), '&quot;A &amp; B&quot; &lt; &#39;C&#39; &gt; &amp;amp;');
});

test('keeps braces in substituted values literal', t => {
	t.is(pupa('Hello {{name}}', {name: 'A & B {name}'}), 'Hello A &amp; B {name}');
	t.is(pupa('{{name}} {label}', {name: '{label}', label: 'menu'}), '{label} menu');
});

test('incomplete double-braced placeholders stay literal', t => {
	const data = {name: 'A & B'};
	let rendered = 0;
	const options = {
		transform({value}) {
			rendered++;
			return value;
		},
	};

	t.is(pupa('{{name} and {{name}}', data, options), '{{name} and A &amp; B');
	t.is(rendered, 1);
	t.is(pupa(String.raw`{{name}\} and \{{name}\}`, data), '{{name}} and {A & B}');
});

test('evaluates mixed placeholders from left to right', t => {
	const keys = [];
	const options = {
		transform({key, value}) {
			keys.push(key);
			return value;
		},
	};

	t.is(pupa('{first} {{second}}', {first: 'One', second: 'Two'}, options), 'One Two');
	t.deepEqual(keys, ['first', 'second']);
});

test('renders another template during a transform', t => {
	const options = {
		transform({key, value}) {
			if (key === 'first') {
				return pupa('\\{label\\} {value}', {value});
			}

			return value;
		},
	};

	t.is(pupa('{{first}} {second}', {first: 'A & B', second: 'C'}, options), '{label} A &amp; B C');
});

test('do not match non-identifiers', t => {
	const fixture = '"*.{json,md,css,graphql,html}"';
	t.is(pupa(fixture, []), fixture);
});

test('ignore missing', t => {
	const template = 'foo{{bar}}{undefined}';
	const options = {ignoreMissing: true};
	t.is(pupa(template, {}, options), template);
});

test('throw on undefined by default', t => {
	t.throws(() => {
		pupa('{foo}', {});
	}, {instanceOf: MissingValueError});
});

test('distinguishes falsy path segments from missing values', t => {
	const data = {zero: 0, empty: '', disabled: false, nullable: null};
	t.is(pupa('{zero} {empty.length} {disabled} {nullable} {zero.child}', data, {ignoreMissing: true}), '0 0 false null {zero.child}');
	t.throws(() => {
		pupa('{nullable.child}', data);
	}, {instanceOf: MissingValueError});
});

test('requires an object or array as data', t => {
	t.throws(() => {
		pupa('{name}', null);
	}, {instanceOf: TypeError, message: 'Expected an `object` or `Array` in the second argument, got `null`'});
});

test('transform function', t => {
	const options = {
		transform: ({value}) => Number.isNaN(Number.parseInt(value, 10)) ? undefined : value,
	};

	// Transform with ignore missing
	t.is(pupa('{0} {1}', ['0', null], {...options, ignoreMissing: true}), '0 {1}');

	// Transform without ignore missing throws
	t.throws(() => pupa('{0} {1}', ['0', null], options), {instanceOf: MissingValueError});
});

test('escaped dots in property names', t => {
	// Basic escaped dot
	t.is(pupa('{phone\\.mobile}', {'phone.mobile': '123'}), '123');

	// HTML escaping with escaped dots
	t.is(pupa('{{phone\\.mobile}}', {'phone.mobile': '<b>123</b>'}), '&lt;b&gt;123&lt;/b&gt;');

	// Multiple escaped dots
	t.is(pupa('{foo\\.bar\\.baz}', {'foo.bar.baz': 'value'}), 'value');

	// Mixed escaped and normal dots
	t.is(pupa('{user.name} {user\\.email}', {
		user: {name: 'John'},
		'user.email': 'john@example.com',
	}), 'John john@example.com');

	// Edge case: property ending with dot
	t.is(pupa('{empty\\.}', {'empty.': 'works'}), 'works');
});

test('filters - basic functionality', t => {
	t.is(pupa('{name | capitalize}', {name: 'john doe'}, filterOptions), 'John doe');
	t.is(pupa('{name | upper}', {name: 'john doe'}, filterOptions), 'JOHN DOE');
	t.is(pupa('{name | lower}', {name: 'JOHN DOE'}, filterOptions), 'john doe');
});

test('filters - chaining', t => {
	t.is(pupa('{name | trim | capitalize}', {name: '  john doe  '}, filterOptions), 'John doe');
	t.is(pupa('{name | capitalize | upper}', {name: 'john doe'}, filterOptions), 'JOHN DOE');
});

test('filters - long chains', t => {
	const filterCount = 4096;
	const data = {value: 0};
	const options = {filters: {increment: value => value + 1}};
	const template = `{{value${' | increment'.repeat(filterCount)}}}`;
	const incomplete = template.slice(0, -2);
	t.is(pupa(template, data, options), String(filterCount));
	t.is(pupa(incomplete, data, options), incomplete);
});

test('filters - with nested properties', t => {
	t.is(pupa('{user.name | upper}', {user: {name: 'john'}}, filterOptions), 'JOHN');
});

test('filters - with HTML escaping', t => {
	t.is(pupa('{{name | upper}}', {name: '<script>alert("xss")</script>'}, filterOptions), '&lt;SCRIPT&gt;ALERT(&quot;XSS&quot;)&lt;/SCRIPT&gt;');
});

test('filters - missing filter error', t => {
	t.throws(() => {
		pupa('{name | nonexistent}', {name: 'john'});
	}, {instanceOf: MissingFilterError, message: 'Missing filter: nonexistent'});
});

test('filters - only own properties are available', t => {
	const data = {name: 'John'};
	const prototype = {
		get upper() {
			throw new Error('An inherited filter getter should not run');
		},
	};
	const filters = Object.create(prototype);
	t.throws(() => {
		pupa('{name | upper}', data, {filters});
	}, {instanceOf: MissingFilterError});
	t.is(pupa('{{name | upper}}', data, {filters, ignoreMissing: true}), '{{name | upper}}');
	t.is(pupa('{name | upper}', data, {filters: {upper: filterOptions.filters.upper}}), 'JOHN');
});

test('filters - missing filter with ignoreMissing', t => {
	const template = '{name | nonexistent}';
	const options = {
		ignoreMissing: true,
		transform() {
			t.fail('The missing filter should stop evaluation before the transform');
		},
	};

	t.is(pupa(template, {name: 'john'}, options), template);
});

test('filters - whitespace handling', t => {
	// Various whitespace patterns should all work
	for (const template of ['{name|upper}', '{name |upper}', '{name| upper}', '{name | upper }']) {
		t.is(pupa(template, {name: 'john'}, filterOptions), 'JOHN');
	}
});

test('filters - edge cases', t => {
	const filters = {
		returnUndefined: () => undefined,
		filter123: value => `[${value}]`,
	};

	// Filter names with numbers
	t.is(pupa('{name | filter123}', {name: 'test'}, {filters}), '[test]');

	// Filter that returns undefined
	t.throws(() => {
		pupa('{name | returnUndefined}', {name: 'test'}, {filters});
	}, {instanceOf: MissingValueError});

	// Filter that returns undefined with ignoreMissing
	t.is(pupa('{name | returnUndefined}', {name: 'test'}, {filters, ignoreMissing: true}), '{name | returnUndefined}');
});

test('filters - interaction with transform function', t => {
	// Transform function applied after filters
	const options = {
		...filterOptions,
		transform: ({value}) => `[${value}]`,
	};

	t.is(pupa('{name | upper}', {name: 'john'}, options), '[JOHN]');
});

test('a transform can recover after a filter returns undefined', t => {
	const calls = [];
	const filters = {
		drop(value) {
			calls.push(['drop', value]);
			return undefined;
		},
		get next() {
			calls.push(['lookup']);
			return value => {
				calls.push(['next', value]);
				return value;
			};
		},
	};

	const options = {
		filters,
		transform({key, value}) {
			calls.push(['transform', key, value]);
			return 'fallback & details';
		},
	};

	t.is(pupa('{{name | drop | next}}', {name: 'Sindre'}, options), 'fallback &amp; details');
	t.deepEqual(calls, [['drop', 'Sindre'], ['lookup'], ['transform', 'name', undefined]]);
});

test('escape sequences for literal braces', t => {
	// Basic escape sequences
	t.is(pupa('Use \\{placeholder\\} syntax', {}), 'Use {placeholder} syntax');
	t.is(pupa('\\{name\\} is {name}', {name: 'John'}), '{name} is John');

	// Mixed escaped and unescaped
	t.is(pupa('Hi {name}! Use \\{key\\} for placeholders', {name: 'John'}), 'Hi John! Use {key} for placeholders');

	// Only escape left brace
	t.is(pupa('\\{incomplete', {}), '{incomplete');

	// Only escape right brace
	t.is(pupa('incomplete\\}', {}), 'incomplete}');

	// Multiple escaped braces
	t.is(pupa('\\{\\{double\\}\\}', {}), '{{double}}');

	// Escaped braces with HTML escaping
	t.is(pupa('\\{\\{html\\}\\} and {{name}}', {name: '<b>test</b>'}), '{{html}} and &lt;b&gt;test&lt;/b&gt;');

	// Escaped braces don't interfere with filters
	t.is(pupa('\\{name | upper\\} but {name | upper}', {name: 'john'}, filterOptions), '{name | upper} but JOHN');

	// Complex example from the issue
	t.is(pupa('Hi, {name}! To declare placeholders, use the syntax \\{foobar\\}', {name: 'John'}), 'Hi, John! To declare placeholders, use the syntax {foobar}');
});

test('escaped closing braces stay literal after keys', t => {
	const data = {name: 'Sindre', 'name\\': 'Backslash'};
	t.is(pupa(String.raw`{name\} {name}`, data), '{name} Sindre');
	t.is(pupa(String.raw`{{name\}} {{name}}`, data), '{{name}} Sindre');
});

test('preserves private-use characters in templates and substituted values', t => {
	const value = '\uE000\uE001\uE002\uE003\uE004\uE005';
	t.is(pupa(String.raw`\{literal\} ${value} {value}`, {value}), `{literal} ${value} ${value}`);
});
