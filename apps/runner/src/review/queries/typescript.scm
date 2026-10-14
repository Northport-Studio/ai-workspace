; Symbols of TypeScript and TSX. `@definition.<kind>` is the symbol, `@name` its name.
(function_declaration name: (identifier) @name) @definition.function
(generator_function_declaration name: (identifier) @name) @definition.function
(class_declaration name: (type_identifier) @name) @definition.class
(abstract_class_declaration name: (type_identifier) @name) @definition.class
(method_definition name: (_) @name) @definition.method
(interface_declaration name: (type_identifier) @name) @definition.interface
(type_alias_declaration name: (type_identifier) @name) @definition.type
(enum_declaration name: (identifier) @name) @definition.enum
(program (lexical_declaration (variable_declarator name: (identifier) @name)) @definition.const)
(program (export_statement (lexical_declaration (variable_declarator name: (identifier) @name)) @definition.const))
(program (expression_statement (call_expression function: (member_expression property: (property_identifier) @method) arguments: (arguments . (string (string_fragment) @name)))) @definition.route (#match? @method "^(get|post|put|patch|delete|all|route|on)$"))
