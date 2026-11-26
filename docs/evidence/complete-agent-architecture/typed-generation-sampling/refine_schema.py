from pathlib import Path
p=Path('crates/oyvyo-agent-sidecar/src/typed_action_proposal.rs');s=p.read_text();start=s.index('    let subject = json!');end=s.index('    let mut action =',start)
s=s[:start]+'''    let document = closed(json!({"kind":{"const":"document"}}), &["kind"]);
    let control = closed(json!({"kind":{"const":"control"},"target_id":{"type":"integer","minimum":0,"maximum":4294967295u64}}), &["kind","target_id"]);
    let resource = closed(json!({"kind":{"const":"native_resource"},"resource_id":{"type":"string","minLength":1,"maxLength":160,"pattern":"^[A-Za-z0-9_.:-]+$"}}), &["kind","resource_id"]);
    let document_predicate = json!({"anyOf":[
        closed(json!({"kind":{"const":"text_appears"},"value":text.clone()}), &["kind","value"]),
        closed(json!({"kind":{"const":"navigation_matches"},"url":{"type":"string","maxLength":2048}}), &["kind","url"])]});
    let control_predicate = json!({"anyOf":[
        closed(json!({"kind":{"const":"control_property_equals"},"property":{"type":"string","enum":["visible","enabled","expanded","checked","selected"]},"value":closed(json!({"kind":{"const":"boolean"},"value":{"type":"boolean"}}), &["kind","value"])}), &["kind","property","value"]),
        closed(json!({"kind":{"const":"control_property_equals"},"property":{"type":"string","enum":["value","text"]},"value":closed(json!({"kind":{"const":"text"},"value":text}), &["kind","value"])}), &["kind","property","value"])]});
    let native_predicate = closed(json!({"kind":{"const":"native_state"},"state":{"anyOf":native}}), &["kind","state"]);
    let expectation = json!({"anyOf":[
        closed(json!({"schema_version":{"const":1},"subject":document,"predicate":document_predicate}), &["schema_version","subject","predicate"]),
        closed(json!({"schema_version":{"const":1},"subject":control,"predicate":control_predicate}), &["schema_version","subject","predicate"]),
        closed(json!({"schema_version":{"const":1},"subject":resource,"predicate":native_predicate}), &["schema_version","subject","predicate"])]});
'''+s[end:]
start=s.index('    closed(',s.index('    action["properties"]["thought"]'));end=s.index('\n}',start)
s=s[:start]+'''    // DOM-only generation cannot mint a visual coordinate witness.
    action["properties"]["x"] = json!({"type":"null"});
    action["properties"]["y"] = json!({"type":"null"});
    closed(json!({"action":action,"expectation":expectation}), &["action","expectation"])'''+s[end:];p.write_text(s)
p=Path('crates/oyvyo-agent-sidecar/src/typed_expectation_host.rs');s=p.read_text();s=s.replace('Planeje uma ação para a TAREFA. Retorne somente', 'Planeje uma ação para a TAREFA. Use exatamente o literal de resultado solicitado, sem incluir a instrução operacional dentro dele. Para navegar, escolha navigation_matches e a URL de destino, nunca text_appears com uma URL. Para um estado booleano, escolha control_property_equals com kind=boolean e a propriedade cujo estado anterior foi explicitamente observado; um rótulo não é estado. x/y devem ser null: este planejamento só tem controles DOM, sem coordenadas visuais autorizadas. Retorne somente',1);p.write_text(s)
