use serde_json::Value;

use crate::{clean_context, truncate_utf8};

pub(super) fn compact_action_fields(fields: &[Value], max_bytes: usize) -> String {
    // The host already ranks sanitized fields by the task. Preserve that order,
    // but reserve room for coverage and put name/value ahead of optional hints.
    let escaped_bytes = |value: &str| {
        serde_json::to_string(value)
            .expect("string serialization")
            .len()
            .saturating_sub(2)
    };
    let header_size = escaped_bytes(&format!(
        "received={}; included={}; omitted={}; partial=false\n",
        fields.len(),
        fields.len(),
        fields.len()
    )) + 2;
    let row_budget = max_bytes.saturating_sub(header_size);
    let mut output = String::new();
    let mut included = 0;
    let mut partial = false;
    for (index, field) in fields.iter().take(20).enumerate() {
        let Some(object) = field.as_object() else {
            partial = true;
            continue;
        };
        let mut line = format!("[{}]", index + 1);
        let mut row_partial = field.get("projection").is_some_and(|projection| {
            ["namePartial", "valuePartial"]
                .iter()
                .any(|key| projection.get(key).and_then(Value::as_bool) == Some(true))
        });
        let mut attributes = 0;
        for key in [
            "name",
            "value",
            "type",
            "role",
            "placeholder",
            "autocomplete",
        ] {
            let Some(value) = object.get(key).and_then(Value::as_str) else {
                continue;
            };
            let selected = clean_context(
                value,
                if matches!(key, "name" | "value") {
                    64
                } else {
                    32
                },
            );
            row_partial |=
                selected.len() < value.split_whitespace().collect::<Vec<_>>().join(" ").len();
            let attribute = format!(
                " {key}={}",
                serde_json::to_string(&selected).expect("string serialization")
            );
            if escaped_bytes(&output)
                + escaped_bytes(&line)
                + escaped_bytes(&attribute)
                + escaped_bytes(" partial=true\n")
                > row_budget
            {
                row_partial = true;
                continue;
            }
            line.push_str(&attribute);
            attributes += 1;
        }
        if attributes == 0 {
            partial = true;
            continue;
        }
        if row_partial {
            line.push_str(" partial=true");
        }
        line.push('\n');
        output.push_str(&line);
        included += 1;
        partial |= row_partial;
    }
    partial |= included < fields.len();
    let header = format!(
        "received={}; included={included}; omitted={}; partial={partial}\n",
        fields.len(),
        fields.len() - included
    );
    if header.len() > max_bytes {
        return truncate_utf8(&header, max_bytes).to_string();
    }
    format!("{header}{output}")
}

pub(super) fn quoted_action_fields(fields: &[Value], budget: usize) -> String {
    let value = compact_action_fields(fields, budget);
    if value.split_once('\n').is_none() {
        return "\"\"".into();
    }
    let encoded = serde_json::to_string(&value).unwrap();
    if encoded.len() <= budget {
        encoded
    } else {
        "\"\"".into()
    }
}

#[cfg(test)]
mod tests {
    use super::{compact_action_fields, quoted_action_fields};
    use serde_json::json;

    #[test]
    fn action_fields_characterization_empty_input_keeps_complete_counts() {
        let output = compact_action_fields(&[], 128);
        assert_eq!(output, "received=0; included=0; omitted=0; partial=false\n");
    }

    #[test]
    fn action_fields_characterization_multibyte_values_survive_quoting() {
        let fields = vec![json!({"name":"Cobalto","value":"37 café 🦜"})];
        let compact = compact_action_fields(&fields, 280);
        assert!(compact.contains("37 café 🦜"), "{compact}");
        let encoded = quoted_action_fields(&fields, 280);
        let decoded: String = serde_json::from_str(&encoded).unwrap();
        assert_eq!(decoded, compact);
    }

    #[test]
    fn action_fields_characterization_budget_restriction_reports_partial_rows() {
        let fields = vec![
            json!({
                "name":"Cobalto quota",
                "value":"Public context. Cobalto quota: 37 café 🦜.",
                "type":"text",
                "role":"textbox",
                "placeholder":"x".repeat(200),
                "autocomplete":"y".repeat(200),
                "projection":{"namePartial":false,"valuePartial":true,"valueRedacted":false}
            }),
            json!({"name":"Other public field","value":"Unrelated"}),
        ];
        for budget in 0..=280 {
            let output = compact_action_fields(&fields, budget);
            assert!(output.len() <= budget, "budget {budget}: {output:?}");
        }
        let output = compact_action_fields(&fields, 280);
        assert!(output.contains("Cobalto quota: 37 café 🦜."), "{output}");
        assert!(output.contains("partial=true"), "{output}");
        assert!(output.contains("received=2"), "{output}");
    }
}
